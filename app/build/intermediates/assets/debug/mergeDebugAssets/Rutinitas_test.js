#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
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
      return rawAssert.deepStrictEqual(normalizeRealmValue(actual), normalizeRealmValue(expected), message);
    },
    notDeepStrictEqual(actual, expected, message) {
      return rawAssert.notDeepStrictEqual(normalizeRealmValue(actual), normalizeRealmValue(expected), message);
    }
  }
);

const candidatePaths = [
  process.argv[2],
  path.join(__dirname, 'Rutinitas.html'),
  path.join(__dirname, 'assets', 'Rutinitas.html'),
  path.join(__dirname, 'dist', 'Rutinitas.html')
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
        if (!eventObj.preventDefault) eventObj.preventDefault = () => {};
        if (!eventObj.stopPropagation) eventObj.stopPropagation = () => {};
        (listeners[eventObj.type] || []).forEach((fn) => fn.call(el, eventObj));
        return true;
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
        el.dispatchEvent({ type: 'click', target: el, ...evOverrides });
        if (el.tagName === 'LABEL' && attrMap.for) {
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
    ctx: sandbox,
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
    setNow(isoOrMs) { currentNowMs = typeof isoOrMs === 'number' ? isoOrMs : new RealDate(isoOrMs).getTime(); engine.render(); },
    advanceMs(ms) { currentNowMs += ms; engine.render(); },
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
    h.ctx.saveState(h.getState());
    h.engine.render();
  }
  return wrapHifzReset(h);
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
    { day: 1, sabaq: { mode: 'half_page', currentPage: 1, subSlot: 0, sundayNewSabaq: false }, prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 2, sabaq: { mode: 'quarter_page', targetJuz: 1, rangeStartPage: 1, rangeEndPage: 21, currentPage: 15, subSlot: 1 }, prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 4, sabaq: { mode: 'one_page', rangeStartPage: 1, rangeEndPage: 22, currentPage: 22, targetCompleted: false }, prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 5, sabaq: { mode: 'one_page', rangeStartPage: 1, rangeEndPage: 22, currentPage: 22, targetCompleted: true }, prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 3, sabaq: { mode: 'half_page', targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, currentPage: 585, subSlot: 0 }, prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 6, sabaq: { mode: 'multi_page', currentPage: 60, pagesPerDay: 3 }, prior: [30], lvPace: 20, lvMag: true, hvJuz: 1, hvMag: false },
    { day: 7, sabaq: { mode: 'ayah', surahNum: 6, startAyah: 111, ayahsPerDay: 12, currentPage: 141 }, prior: [1, 30], lvPace: 20, lvMag: true, hvJuz: 1, hvMag: false },
    { day: 8, sabaq: { mode: 'one_page', currentPage: 141 }, prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 1, sabaq: { mode: 'one_page', currentPage: 142 }, prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 4, sabaq: { mode: 'quarter_page', currentPage: 165, subSlot: 2 }, prior: [], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: true },
    { day: 5, sabaq: { mode: 'half_page', targetJuz: 18, rangeStartPage: 342, rangeEndPage: 361, currentPage: 350, subSlot: 1 }, prior: [1, 2, 3, 4, 5, 6, 7, 8], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false },
    { day: 6, sabaq: { mode: 'ayah', surahNum: 45, startAyah: 1, ayahsPerDay: 20, currentPage: 499, sundayNewSabaq: true }, prior: [1, 2, 3, 4, 5, 6, 7, 8], lvPace: 10, lvMag: false, hvJuz: 2, hvMag: true },
    { day: 7, sabaq: { mode: 'ayah', surahNum: 18, startAyah: 1, targetStartSurahNum: 18, targetStartAyah: 1, targetEndSurahNum: 18, targetEndAyah: 110, rangeStartPage: 293, rangeEndPage: 304, currentPage: 293, ayahsPerDay: 10 }, prior: [1, 2, 3, 4, 5, 6, 7, 8], lvPace: 10, lvMag: false, hvJuz: 2, hvMag: true },
    { day: 8, sabaq: { mode: 'one_page', targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, currentPage: 590 }, prior: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: true },
    { day: 9, sabaq: { mode: 'one_page', currentPage: 604, sabaqCompleted: true }, prior: [], lvPace: 10, lvMag: false, hvJuz: 2, hvMag: true },
    { day: 2, sabaq: { mode: 'ayah', targetJuz: 1, rangeStartPage: 1, rangeEndPage: 21, surahNum: 1, startAyah: 1, targetStartSurahNum: 1, targetStartAyah: 1, targetEndSurahNum: 2, targetEndAyah: 141, ayahsPerDay: 7, currentPage: 1 }, prior: [29, 30], lvPace: 10, lvMag: false, hvJuz: 1, hvMag: false }
  ];

  for (const cfg of configs) {
    for (const pSrc of ['manual', 'gps']) {
      for (const profId of ['profile_1', 'profile_2', 'profile_3']) {
        for (const frozen of [false, true]) {
          h.engine.setState({
            phaseDay: cfg.day,
            sabaq: cfg.sabaq,
            sabqiHistory: [],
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
    'toggleWidgetSurfaceBtn', 'addHomeWidgetBtn', 'widgetActivationHint',
    'blockWindow', 'subStepTime', 'detachedSabaqTitle', 'presetBandungBtn',
    'openScheduleSheetBtn', 'scheduleHandleSummary', 'sheetDragZone',
    'closeSettingsBtn', 'protocolCatBar', 'unifiedDayGroup'
  ]) {
    assert.strictEqual(htmlIds.includes(remId), false, `Elemen terhapus #${remId} masih ada di HTML`);
  }
  for (const reqId of [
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
    'quranPrevPageBtn', 'quranSearchOverlay', 'quranSearchModal', 'quranSearchHeading', 'quranSearchCloseBtn',
    'quranTargetPicker', 'quranPagePicker', 'quranSurahPicker', 'quranJumpInput', 'quranJumpBtn',
    'quranSearchFeedback', 'quranCloseBtn', 'quranSourceAttribution'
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

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), false);
  for (const cat of ['schedule', 'hifz', 'prayer', 'system']) {
    h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === cat);
    const activeNav = h.document.querySelectorAll('.nav-pill-btn').find((b) => b.dataset.navView === cat);
    assert.ok(activeNav && activeNav.classList.contains('is-active'));
    const visiblePanels = h.document.querySelectorAll('.protocol-cat-panel').filter((p) => !p.classList.contains('hidden'));
    assert.strictEqual(visiblePanels.length, 1);
    assert.strictEqual(visiblePanels[0].dataset.catPanel, cat);
  }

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
  assert.ok(strictSched.conflicts.some((c) => c.includes('tidak digeser melewati evaluasi 21:15')));
  assert.strictEqual(strictPrimary.start, '04:45');
  assert.strictEqual(strictPrimary.end, '06:15');
});

test('04. Khatam 1 -> 604 & Target Juz (5 mode), batas pace, 125 mode switch, sapuan 50.900 unit & 24.356 batas sf-grid', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:00:00+07:00' });

  const expectedFull = [
    [{ mode: 'one_page', currentPage: 1, subSlot: 0 }, 604],
    [{ mode: 'half_page', currentPage: 1, subSlot: 0 }, 1208],
    [{ mode: 'quarter_page', currentPage: 1, subSlot: 0 }, 2416],
    [{ mode: 'multi_page', currentPage: 1, subSlot: 0, pagesPerDay: 3 }, 202]
  ];
  for (const [init, steps] of expectedFull) {
    let cur = h.ctx.normalizeSabaqState(init);
    for (let i = 0; i < steps; i += 1) {
      const d = h.ctx.describeCurrentSabaqUnit(cur);
      assert.strictEqual(d.isCompleted, false);
      assert.ok(d.startText && d.startSub && d.finishText && d.finishSub);
      cur = d.nextState();
    }
    assert.strictEqual(cur.sabaqCompleted, true);
    assert.strictEqual(cur.targetCompleted, false);
    assert.strictEqual(cur.currentPage, 604);
    const afterDone = h.ctx.describeCurrentSabaqUnit(cur);
    assert.strictEqual(afterDone.isCompleted, true);
    assert.strictEqual(afterDone.startText, 'Hal. 1 Baris 1');
    assert.strictEqual(afterDone.finishText, 'Hal. 604 Baris 15');
  }

  let juz30Cur = h.ctx.normalizeSabaqState({ mode: 'one_page', ...h.ctx.getSabaqJuzPresetPatch(30) });
  for (let i = 0; i < 23; i += 1) {
    const d = h.ctx.describeCurrentSabaqUnit(juz30Cur);
    assert.strictEqual(d.cue, 'Target · Juz 30 (Hal. 582–604)');
    juz30Cur = d.nextState();
  }
  assert.strictEqual(juz30Cur.targetCompleted, true);
  assert.strictEqual(juz30Cur.sabaqCompleted, false);
  const juz30Done = h.ctx.describeCurrentSabaqUnit(juz30Cur);
  assert.strictEqual(juz30Done.startText, 'Hal. 582 Baris 1');
  assert.strictEqual(juz30Done.finishText, 'Hal. 604 Baris 15');
  assert.ok(juz30Done.cue.includes('Target Juz 30 selesai'));

  let ayahCur = h.ctx.normalizeSabaqState({ mode: 'ayah', surahNum: 1, startAyah: 1, ayahsPerDay: 50 });
  let ayahSteps = 0;
  while (!ayahCur.sabaqCompleted && ayahSteps < 300) {
    ayahCur = h.ctx.describeCurrentSabaqUnit(ayahCur).nextState();
    ayahSteps += 1;
  }
  assert.strictEqual(ayahCur.sabaqCompleted, true);
  assert.strictEqual(ayahCur.surahNum, 114);
  assert.strictEqual(ayahCur.startAyah, 6);

  for (const jNum of [13, 14, 16, 17, 25, 27, 28, 29, 30]) {
    let jCur = h.ctx.normalizeSabaqState({ mode: 'ayah', ...h.ctx.getSabaqJuzPresetPatch(jNum), ayahsPerDay: 25 });
    let jGuard = 0;
    while (!jCur.targetCompleted && !jCur.sabaqCompleted && jGuard < 400) {
      jCur = h.ctx.describeCurrentSabaqUnit(jCur).nextState();
      jGuard += 1;
    }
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
  assert.match(h.engine.getPrescription(3, 1, h.now()).steps[2].cue, /rawan tidak lancar/i);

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
        h.engine.setState({
          sabaq: {
            mode: fromMode, currentPage: seedPage,
            subSlot: fromMode === 'quarter_page' ? 2 : (fromMode === 'half_page' ? 1 : 0),
            pagesPerDay: 2, surahNum: sNum, startAyah: sAyah,
            ayahsPerDay: 10, sundayNewSabaq: false, sabaqCompleted: seedPage >= 604
          }
        });
        h.setInput('selSabaqMode', toMode);
        assert.strictEqual(h.getState().sabaq.mode, toMode);
        if (seedPage < 604) assert.ok(Math.abs(h.getState().sabaq.currentPage - seedPage) <= 1);
        else assert.strictEqual(h.getState().sabaq.sabaqCompleted, true);
        switchCount += 1;
      }
    }
  }
  assert.strictEqual(switchCount, 125);

  let unitChecks = 0;
  for (let pg = 1; pg <= 604; pg += 1) {
    for (let q = 0; q < 4; q += 1) {
      const d = h.ctx.describeCurrentSabaqUnit({ mode: 'quarter_page', currentPage: pg, subSlot: q });
      const nxt = d.nextState();
      assert.ok(d.unitShort.length > 0 && d.startText && d.startSub && d.finishText && d.finishSub);
      assert.ok(nxt.sabaqCompleted || nxt.currentPage > pg || nxt.subSlot === q + 1);
      unitChecks += 1;
    }
    for (let hf = 0; hf < 2; hf += 1) {
      const d = h.ctx.describeCurrentSabaqUnit({ mode: 'half_page', currentPage: pg, subSlot: hf });
      const nxt = d.nextState();
      assert.ok(d.unitShort.length > 0 && d.startText && d.finishText);
      assert.ok(nxt.sabaqCompleted || nxt.currentPage > pg || nxt.subSlot === hf + 1);
      unitChecks += 1;
    }
    const dOne = h.ctx.describeCurrentSabaqUnit({ mode: 'one_page', currentPage: pg });
    assert.ok(dOne.unitShort.length > 0 && dOne.startText && dOne.finishText && (dOne.nextState().sabaqCompleted || dOne.nextState().currentPage === pg + 1));
    unitChecks += 1;
    for (let ppd = 1; ppd <= 5; ppd += 1) {
      const dMul = h.ctx.describeCurrentSabaqUnit({ mode: 'multi_page', currentPage: pg, pagesPerDay: ppd });
      const nxt = dMul.nextState();
      assert.ok(dMul.startText && dMul.finishText && nxt.currentPage <= 604 && (pg + ppd > 604 ? nxt.sabaqCompleted : nxt.currentPage === pg + ppd));
      unitChecks += 1;
    }
  }
  for (const s of h.sandbox.SURAHS_114) {
    for (let a = 1; a <= s.ayahs; a += 1) {
      for (const apd of [1, 3, 5, 10, 15, 25, 50]) {
        const dAy = h.ctx.describeCurrentSabaqUnit({ mode: 'ayah', surahNum: s.n, startAyah: a, ayahsPerDay: apd });
        const nxt = dAy.nextState();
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
  let sabaq = h.ctx.normalizeSabaqState({ mode: 'quarter_page', currentPage: 24, subSlot: 0 });
  let history = [];
  const expectedLines = [null, null, null, null, null, null, null, 'Baris 1–4', 'Baris 1–8', 'Baris 1–12', null];

  for (let step = 0; step < expectedLines.length; step += 1) {
    const desc = h.ctx.describeCurrentSabaqUnit(sabaq);
    history = [...history, h.ctx.createSabqiRecord(desc)].slice(-7);
    sabaq = desc.nextState();
    const nextDesc = h.ctx.describeCurrentSabaqUnit(sabaq);
    const partial = h.ctx.getPartialPageSpan(history, nextDesc);
    const maxGrad = h.ctx.getMaxGraduatedNewPage(history, nextDesc);
    assert.strictEqual(partial ? partial.label : null, expectedLines[step]);
    assert.strictEqual(maxGrad, step < 10 ? 23 : 24);
  }

  h.engine.resetState({
    schemaVersion: 10,
    phaseDay: 1,
    completedDate: '2026-11-16',
    sabaq: { mode: 'half_page', currentPage: 25, subSlot: 0, sundayNewSabaq: true },
    sabqiHistory: []
  });
  const mixHist = [
    h.ctx.createSabqiRecord({ mode: 'half_page', startPage: 25, startLine: 1, endLine: 8, subSlot: 0 }),
    h.ctx.createSabqiRecord({ mode: 'quarter_page', startPage: 25, startLine: 9, endLine: 12, subSlot: 2 })
  ];
  const mixNextSamePage = h.ctx.describeCurrentSabaqUnit({ mode: 'quarter_page', currentPage: 25, subSlot: 3 });
  assert.strictEqual(h.ctx.getPartialPageSpan(mixHist, mixNextSamePage), null);
  assert.deepStrictEqual(h.getState().conservedPartialSpans, {});
  h.ctx.syncConservedPartialSpans(mixHist, mixNextSamePage);
  assert.strictEqual(h.getState().conservedPartialSpans[25].label, 'Baris 1–12');

  const mixNextPage26 = h.ctx.describeCurrentSabaqUnit({ mode: 'one_page', currentPage: 26 });
  // [FIX-SABQI-OVERLAP] Selama 25 Baris 1-12 masih aktif di mixHist (Sabqi), tidak boleh bocor ke Manzil
  assert.strictEqual(h.ctx.getPartialPageSpan(mixHist, mixNextPage26), null);
  const mixEvictedHist = [26, 27, 28, 29, 30, 31, 32].map((pg) => ({ unitShort: `Halaman ${pg}`, approxPage: pg, mode: 'one_page' }));
  const mixSpan = h.ctx.getPartialPageSpan(mixEvictedHist, h.ctx.describeCurrentSabaqUnit({ mode: 'one_page', currentPage: 33 }));
  assert.ok(mixSpan && mixSpan.page === 25 && mixSpan.label === 'Baris 1–12');

  const mixCompleteHist = [...mixHist, h.ctx.createSabqiRecord({ mode: 'quarter_page', startPage: 25, startLine: 13, endLine: 15, subSlot: 3 })];
  assert.strictEqual(h.ctx.getPartialPageSpan(mixCompleteHist, mixNextPage26), null);
  assert.strictEqual(h.getState().conservedPartialSpans[25].label, 'Baris 1–12');
  h.ctx.syncConservedPartialSpans(mixCompleteHist, mixNextPage26);
  assert.strictEqual(h.getState().conservedPartialSpans[25], undefined);

  h.engine.resetState({
    schemaVersion: 10,
    phaseDay: 1,
    completedDate: '2026-11-16',
    sabaq: { mode: 'half_page', currentPage: 25, subSlot: 0, sundayNewSabaq: true },
    sabqiHistory: []
  });
  h.setNow('2026-11-16T21:20:00+07:00');
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  h.engine.setState({ sabaq: { mode: 'one_page', currentPage: 26, subSlot: 0, sundayNewSabaq: true } });
  for (let d = 0; d < 7; d += 1) {
    h.setNow(`2026-11-${17 + d}T21:20:00+07:00`);
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
  }
  const halfSpan = h.ctx.getPartialPageSpan(h.getState().sabqiHistory, h.getState().sabaq);
  assert.ok(halfSpan && halfSpan.page === 25 && halfSpan.label === 'Baris 1–8');
  assert.strictEqual(h.ctx.getMaxGraduatedNewPage(h.getState().sabqiHistory, h.getState().sabaq), 24);
  h.click('undoBtn');
  assert.strictEqual(h.getState().sabqiHistory.length, 7);

  h.engine.resetState({
    schemaVersion: 10,
    phaseDay: 1,
    completedDate: '2026-11-16',
    sabaq: { mode: 'ayah', surahNum: 66, startAyah: 1, ayahsPerDay: 5, currentPage: 560 },
    sabqiHistory: [],
    conservedPartialSpans: {}
  });
  const crossHist = [h.ctx.createSabqiRecord({
    mode: 'ayah',
    approxPage: 560,
    segments: [
      { surahNum: 65, startAyah: 10, endAyah: 12 },
      { surahNum: 66, startAyah: 1, endAyah: 2 }
    ]
  })];
  const nextCrossDesc = h.ctx.describeCurrentSabaqUnit({ mode: 'ayah', surahNum: 66, startAyah: 3, ayahsPerDay: 5, currentPage: 560 });
  h.ctx.getPartialPageSpan(crossHist, nextCrossDesc);
  assert.deepStrictEqual(h.getState().conservedPartialSpans, {});
  h.ctx.syncConservedPartialSpans(crossHist, nextCrossDesc);
  assert.ok(h.getState().conservedPartialSpans[560] && h.getState().conservedPartialSpans[560].to.s === 66 && h.getState().conservedPartialSpans[560].to.a === 2);

  for (const testMode of ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah']) {
    h.engine.resetState({
      schemaVersion: 10,
      phaseDay: 1,
      completedDate: '2026-11-16',
      sabaq: testMode === 'multi_page'
        ? { mode: 'multi_page', currentPage: 23, subSlot: 0, pagesPerDay: 2, sundayNewSabaq: true }
        : (testMode === 'ayah'
          ? { mode: 'ayah', surahNum: 2, startAyah: 146, ayahsPerDay: 15, currentPage: 23, sundayNewSabaq: true }
          : { mode: testMode, currentPage: 23, subSlot: 0, sundayNewSabaq: true }),
      sabqiHistory: []
    });
    for (let d = 0; d < 7; d += 1) {
      h.setNow(`2026-11-${16 + d}T21:20:00+07:00`);
      passManzilAndSabqiForTest(h);
      h.click('gatePassBtn');
    }
    const st = h.getState();
    assert.strictEqual(st.sabqiHistory.length, 7, `Sabqi queue terpotong pada mode ${testMode}`);
    assert.strictEqual(h.ctx.getValidSabqiHistory(st.sabqiHistory, st.sabaq).length, 7);
    const rx = h.engine.getPrescription(st.hifzPhase, st.phaseDay, h.now());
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
        HighVolumeJuzPerDay: 2,
        HighVolumeMaghribOn: true,
        priorJuzList: [29, 30],
        hvNextJuz: 1,
        sabaq: { mode: 'one_page', currentPage: 149 },
        sabqiHistory: [142, 143, 144, 145, 146, 147, 148].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' }))
      }
    }
  });
  const seen = [];
  const startHvMs = new Date('2026-11-16T21:20:00+07:00').getTime();
  for (let d = 0; d < 6; d += 1) {
    h.setNow(startHvMs + (d * 86400000));
    seen.push(h.engine.getPrescription(4, d + 1, h.now()).hvRange.firstJuz);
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
  assert.strictEqual(h.getState().hvNextJuz, 1);

  h.click('hvMaghribToggle');
  assert.strictEqual(h.getState().HighVolumeMaghribOn, true);

  // Regresi paritas pada roster ganjil (9 Juz: 1–7, 29, 30 -> 184 hal > 141) dengan kursor pada indeks ganjil (hvNextJuz = 2)
  h.engine.setState({
    HighVolumeJuzPerDay: 2,
    HighVolumeMaghribOn: true,
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 29, 30],
    hvNextJuz: 2,
    sabaq: { mode: 'one_page', targetJuz: 8, rangeStartPage: 142, rangeEndPage: 161, currentPage: 142 },
    sabqiHistory: []
  });
  h.setInput('settingsPhaseDayInput', '1');
  assert.strictEqual(h.getState().hvNextJuz, 2);

  h.engine.setState({
    hvNextJuz: 10,
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    sabaq: { mode: 'one_page', currentPage: 220 },
    sabqiHistory: [213, 214, 215, 216, 217, 218, 219].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' }))
  });
  h.setInput('inpSabaqPage', 23);
  assert.strictEqual(h.getState().hvNextJuz, 1);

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
    sabaq: { mode: 'one_page', currentPage: 44, subSlot: 0, pagesPerDay: 1, surahNum: 2, startAyah: 260, ayahsPerDay: 10, sundayNewSabaq: false, sabaqCompleted: false },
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

  assert.strictEqual(h.getState().sabaq.currentPage, 44);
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
    sabaq: { mode: 'one_page', targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, currentPage: 590 },
    lvMaghribEnabled: true,
    lvPace: 20,
    lvManzilPage: null,
    hvNextJuz: null,
    conservedPartialSpans: { 585: { page: 585, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' } },
    prayerSource: 'gps',
    gpsMethod: 'mwl',
    subuhOffsetMins: 20
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  h.setInput('selRoutineProfile', 'profile_3');
  h.click('openUnifiedBlockEditorBtn');
  h.setInput('inpUnifiedTitle', 'Rutinitas Umum');
  h.click('saveUnifiedBlockBtn');

  h.click('exportScheduleBtn');
  const exported = h.getLastExportedText();
  assert.ok(exported && exported.includes('Rutinitas Umum'));

  const h2 = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  const fi = h2.el('importScheduleFileInput');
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
    assert.ok(h2.el('drawerFeedback').textContent.startsWith('UPLOAD GAGAL:') || h2.el('drawerFeedback').textContent === 'KESALAHAN PARSING JSON');
  }

  fi.files = [{ _text: exported }];
  fi.dispatchEvent({ type: 'change', target: fi });
  assert.strictEqual(h2.getState().themePreference, 'dark');
  assert.deepStrictEqual(Array.from(h2.getState().priorJuzList), [29, 30]);
  assert.strictEqual(h2.getState().sabaq.targetJuz, 30);
  assert.strictEqual(h2.getState().lvManzilPage, 562);
  assert.strictEqual(h2.getState().hvNextJuz, null);
  assert.strictEqual(h2.getState().prayerSource, 'gps');
  assert.strictEqual(h2.getState().gpsMethod, 'mwl');
  assert.strictEqual(h2.getState().subuhOffsetMins, 20);
  assert.strictEqual(h2.getState().conservedPartialSpans[585].label, 'Baris 1–8');
  assert.strictEqual(h2.getState().activeRoutineProfileId, 'profile_3');
  assert.strictEqual(h2.getState().routineProfiles.profile_3.customRoutines[0].title, 'Rutinitas Umum');

  const emptyBundle = JSON.stringify({
    schemaVersion: 10,
    hifzProgress: {
      phaseDay: 1,
      sabaq: { mode: 'one_page', currentPage: 1 },
      sabqiHistory: [],
      priorJuzList: [],
      lvManzilPage: null,
      hvNextJuz: null
    }
  });
  fi.files = [{ _text: emptyBundle }];
  fi.dispatchEvent({ type: 'change', target: fi });
  assert.strictEqual(h2.getState().lvManzilPage, null);
  assert.strictEqual(h2.getState().hvNextJuz, null);
});

test('09. Nol-migrasi v1-v9, tie-break updatedAt window.name vs localStorage, IndexedDB async hydration, content:// & QuotaExceededError', async () => {
  const hLegacyKeys = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialStorage: {
      rutinitas_hifz_id_state_v1: { hifzPhase: 4, phaseDay: 5, activeDate: '2026-11-16', completedIds: ['primary_hifz'], sabaq: { mode: 'one_page', currentPage: 160 } },
      minimalist_hifz_routine_state_v9: { hifzPhase: 4, phaseDay: 9, completedDate: '2026-11-16' },
      routine_hifz_state_v10: { schemaVersion: 10, hifzPhase: 4, phaseDay: 9, completedDate: '2026-11-16' },
      [STORAGE_KEY]: { schemaVersion: 9, hifzPhase: 4, phaseDay: 7, completedDate: '2026-11-16' }
    }
  });
  assert.strictEqual(hLegacyKeys.getState().schemaVersion, 10);
  assert.strictEqual(hLegacyKeys.getState().hifzPhase, 3);
  assert.strictEqual(hLegacyKeys.getState().sabaq.currentPage, 1);
  assert.strictEqual(hLegacyKeys.getState().phaseDay, 1);
  assert.deepStrictEqual(Array.from(hLegacyKeys.getState().completedBlocksToday), []);

  const hOldWin = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialWindowName: `RUTIN_V10:${JSON.stringify({ schemaVersion: 9, phaseDay: 8 })}`
  });
  assert.strictEqual(hOldWin.getState().phaseDay, 1);

  const olderPayload = { schemaVersion: 10, phaseDay: 2, sabaq: { mode: 'one_page', currentPage: 10 }, completedDate: '2026-11-16', updatedAt: 1000 };
  const newerPayload = { schemaVersion: 10, phaseDay: 6, sabaq: { mode: 'one_page', currentPage: 25 }, completedDate: '2026-11-16', updatedAt: 5000 };
  const hTie = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialStorage: { [STORAGE_KEY]: olderPayload },
    initialWindowName: `RUTIN_V10:${JSON.stringify(newerPayload)}`
  });
  assert.strictEqual(hTie.getState().phaseDay, 6);
  assert.strictEqual(hTie.getState().sabaq.currentPage, 25);

  const idbNewer = JSON.stringify({ schemaVersion: 10, sabaq: { mode: 'one_page', currentPage: 77 }, completedDate: '2026-11-16', updatedAt: 999999 });
  const hIdb = createAppHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialStorage: { [STORAGE_KEY]: olderPayload },
    initialIdbRaw: idbNewer
  });
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(hIdb.getState().sabaq.currentPage, 77);

  for (const raw of ['{broken', 'null', '[]', '"str"']) {
    const hBad = createAppHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00', initialStorage: { [STORAGE_KEY]: raw } });
    assert.strictEqual(hBad.getState().hifzPhase, 3);
  }

  const hContent = createAppHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00', protocol: 'content:' });
  assert.strictEqual(hContent.el('freezeBanner').classList.contains('hidden'), false);
  assert.match(hContent.el('freezeReasonText').textContent, /content:\/\//);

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

  assert.strictEqual(st.undoStack.length, 10);
  const seenTypes = new Set(st.undoStack.map((a) => a.type));
  for (const reqType of ['start_timer', 'reset_timer', 'substep', 'substep_complete', 'block', 'gate', 'sabqi_freeze']) {
    assert.ok(seenTypes.has(reqType), `Tipe undo hilang: ${reqType}`);
  }
  while (st.undoStack.length > 0) h.click('undoBtn');
  assert.deepStrictEqual(stripMeta(st), snap);
  assert.ok(st.updatedAt > 0);

  for (let i = 0; i < 35; i += 1) h.ctx.pushUndoAction({ type: 'block', blockId: `b_${i}` });
  assert.strictEqual(st.undoStack.length, 30);
  assert.strictEqual(st.undoStack[0].blockId, 'b_5');
  assert.strictEqual(st.undoStack[29].blockId, 'b_34');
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
  assert.strictEqual(selNight.targetSecs, 5 * 3600);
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
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABQI');
  h.click('previewSpanNextBtn');
  assert.match(h.el('subStepLabel').textContent, /PRATINJAU 2\/2/);
  h.click('previewSpanPrevBtn');
  assert.match(h.el('subStepLabel').textContent, /PRATINJAU 1\/2/);

  h.engine.setState({ sabaqFrozen: false, sabaq: { mode: 'one_page', currentPage: 23 } });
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
        sabaq: { mode: 'one_page', currentPage: 1, sundayNewSabaq: true }
      }
    }
  });
  const st = h.getState();
  assert.strictEqual(st.hifzPhase, 3);

  st.sabaq.sundayNewSabaq = false;
  h.setNow('2026-11-22T21:20:00+07:00');
  h.click('gatePassBtn');
  assert.strictEqual(st.sabaq.currentPage, 1);
  h.click('undoBtn');
  st.sabaq.sundayNewSabaq = true;

  let dayOffset = 0;
  for (let pg = 1; pg <= 141; pg += 1) {
    h.setNow(startMs + (dayOffset * 86400000));
    dayOffset += 1;
    assert.strictEqual(st.sabaq.currentPage, pg);
    assert.strictEqual(st.hifzPhase, 3);
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
    if (pg <= 7) assert.strictEqual(h.ctx.getLVManzilContext().maxGrad, 0);
    if (pg === 8) {
      assert.strictEqual(h.ctx.getLVManzilContext().maxGrad, 1);
      assert.deepStrictEqual(Array.from(h.ctx.getLVManzilContext().pool), [1]);
    }
  }
  assert.strictEqual(st.sabaq.currentPage, 142);
  assert.strictEqual(st.hifzPhase, 4);
  assert.strictEqual(st.sabqiHistory.length, 7);

  for (let pg = 142; pg <= 604; pg += 1) {
    h.setNow(startMs + (dayOffset * 86400000));
    dayOffset += 1;
    assert.strictEqual(st.sabaq.currentPage, pg);
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
  }
  assert.strictEqual(st.sabaq.sabaqCompleted, true);
  assert.strictEqual(st.sabaq.currentPage, 604);

  for (let rem = 6; rem >= 0; rem -= 1) {
    h.setNow(startMs + (dayOffset * 86400000));
    dayOffset += 1;
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
    assert.strictEqual(st.sabqiHistory.length, rem);
  }
  assert.strictEqual(h.ctx.getHighVolumeMemorizedJuzList(604, null, [], { startPage: 1, endPage: 604 }).length, 30);

  h.setNow('2026-11-16T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1, 2, 3, 4, 5, 6, 7],
    sabaq: { mode: 'one_page', ...h.ctx.getSabaqJuzPresetPatch(30), sundayNewSabaq: true }
  });
  assert.strictEqual(h.getState().hifzPhase, 3);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    sabaq: { mode: 'one_page', ...h.ctx.getSabaqJuzPresetPatch(30), sundayNewSabaq: true }
  });
  assert.strictEqual(h.getState().hifzPhase, 4);
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().sabaq.currentPage, 583);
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
        sabaq: { mode: 'one_page', currentPage: 25 },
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

  h.engine.setState({ sabqiHistory: [{ unitShort: 'Halaman 24', approxPage: 24, mode: 'one_page' }] });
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
    sabaq: { mode: 'one_page', currentPage: 604, sabaqCompleted: true },
    sabqiHistory: [598, 599, 600, 601, 602, 603, 604].map((pg) => ({ unitShort: `Halaman ${pg}`, approxPage: pg, mode: 'one_page' })),
    completedBlocksToday: []
  });
  h.setNow('2026-11-18T21:20:00+07:00');
  for (let rem = 6; rem >= 0; rem -= 1) {
    h.getState().completedBlocksToday = [];
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
    assert.strictEqual(h.getState().sabqiHistory.length, rem);
  }
});

test('15. Manzil <7 Juz sapuan penuh tanpa & dengan priorJuz [30] (49.095 cek), kolam kosong, Maghrib split & stepper', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:10:00+07:00' });

  const rxEmpty = h.engine.getPrescription(3, 1, h.now());
  assert.strictEqual(rxEmpty.steps[0].startText, null);
  assert.strictEqual(rxEmpty.steps[0].finishText, null);
  assert.ok(rxEmpty.steps[0].cue.includes('Belum ada Manzil'));
  h.engine.render();
  assert.strictEqual(h.el('subStepNote').textContent, 'Selesaikan Sabqi 7 hari atau isi Juz Hafalan Lama.');

  h.engine.setState({
    phaseDay: 1,
    priorJuzList: [29, 30],
    lvManzilPage: 562,
    sabaq: { mode: 'one_page', currentPage: 10 },
    sabqiHistory: [3, 4, 5, 6, 7, 8, 9].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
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
      const hist = Array.from({ length: 7 }, (_, i) => ({ unitShort: `Halaman ${maxGrad + 1 + i}`, approxPage: maxGrad + 1 + i, mode: 'one_page' }));
      h.engine.setState({ priorJuzList: [], lvMaghribEnabled: pace === 20, lvPace: pace, lvManzilPage: 1, sabaq: { mode: 'one_page', currentPage: maxGrad + 8 }, sabqiHistory: hist });
      const ctx = h.ctx.getLVManzilContext();
      const covered = new Set();
      const cycleDays = Math.ceil(ctx.pool.length / pace);
      for (let d = 0; d < cycleDays; d += 1) {
        const sl = h.ctx.getLVManzilSlice(ctx, h.getState().lvManzilPage, 0, pace);
        assert.strictEqual(sl.passNo, d + 1);
        assert.strictEqual(sl.cycleDays, cycleDays);
        sl.pages.forEach((p) => covered.add(p));
        h.ctx.advanceLowVolumeManzilCursor();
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
      const hist = Array.from({ length: 7 }, (_, i) => ({ unitShort: `Halaman ${maxGrad + 1 + i}`, approxPage: maxGrad + 1 + i, mode: 'one_page' }));
      h.engine.setState({ priorJuzList: [30], lvMaghribEnabled: pace === 20, lvPace: pace, lvManzilPage: 1, sabaq: { mode: 'one_page', currentPage: maxGrad + 8 }, sabqiHistory: hist });
      const ctx = h.ctx.getLVManzilContext();
      const covered = new Set();
      const cycleDays = Math.ceil(ctx.pool.length / pace);
      for (let d = 0; d < cycleDays; d += 1) {
        const sl = h.ctx.getLVManzilSlice(ctx, h.getState().lvManzilPage, 0, pace);
        assert.strictEqual(sl.passNo, d + 1);
        assert.strictEqual(sl.cycleDays, cycleDays);
        sl.pages.forEach((p) => covered.add(p));
        h.ctx.advanceLowVolumeManzilCursor();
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

  h.engine.setState({ priorJuzList: [29, 30], lvMaghribEnabled: false, lvPace: 10, lvManzilPage: 562, sabaq: { mode: 'one_page', currentPage: 1 }, sabqiHistory: [], phaseDay: 1 });
  h.click('incDayBtn');
  assert.strictEqual(h.getState().lvManzilPage, 572);
  h.click('decDayBtn');
  assert.strictEqual(h.getState().lvManzilPage, 562);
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
  assert.strictEqual(h.wakeLockLog.requests, 1);
  assert.strictEqual(h.wakeLockLog.active, true);

  h.setNow('2026-11-16T08:20:00+07:00');
  assert.strictEqual(h.getChimeCount(), 1);
  assert.strictEqual(h.getOscillatorCount(), 6);
  assert.strictEqual(h.getState().blockTimers.custom_bg_timer.alarmFired, true);

  h.setNow('2026-11-16T08:30:00+07:00');
  assert.strictEqual(h.getOscillatorCount(), 12);
  assert.strictEqual(h.getState().blockTimers.primary_hifz_step_0.alarmFired, true);

  h.click('toggleTimerAlarmBtn');
  assert.strictEqual(h.getState().timerAlarmEnabled, false);
  h.getState().blockTimers.extra_mute = { startedAtMs: h.now().getTime() - 70000, durSecs: 60 };
  h.engine.evaluateAlarms(h.now());
  assert.strictEqual(h.getOscillatorCount(), 12);

  h.document.visibilityState = 'hidden';
  h.document.dispatchEvent({ type: 'visibilitychange' });
  await Promise.resolve();
  assert.strictEqual(h.wakeLockLog.releases, 1);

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
        manzilDawnPassedToday: true,
        sabqiDawnPassedToday: true,
        sabaq: { mode: 'one_page', currentPage: 30 }
      }
    }
  });
  hRst.click('gatePassBtn');
  assert.strictEqual(hRst.getState().phaseDay, 5);
  assert.strictEqual(hRst.getState().sabaq.currentPage, 31);
  hRst.click('resetTodayBtn');
  assert.strictEqual(hRst.getState().phaseDay, 4);
  assert.strictEqual(hRst.getState().sabaq.currentPage, 30);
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
  assert.strictEqual(hUp.el('stateLabel').textContent, 'BERIKUTNYA · 16:00 → 17:00');

  hUp.engine.setState({ completedBlocksToday: ['primary_hifz', 'sore_test'] });
  hUp.setNow('2026-11-16T21:00:00+07:00');
  assert.strictEqual(hUp.engine.getSelection().status, 'UPCOMING');
  assert.strictEqual(hUp.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(hUp.el('primaryActionBtn').disabled, true);
  assert.strictEqual(hUp.el('primaryActionBtn').textContent, 'TERKUNCI');

  hUp.engine.setState({
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    sabaq: { mode: 'one_page', currentPage: 200 },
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
        primarySubStep: 1,
        blockTimers: {
          primary_hifz_window: { startedAtMs: startMs, durSecs: 5400 },
          primary_hifz_step_1: { startedAtMs: startMs + 1800000, durSecs: 1800, alarmFired: true }
        }
      }
    }
  });
  assert.strictEqual(hOv.el('windowSubtimerKicker').textContent, 'SISA RENTANG 90 MENIT');
  assert.strictEqual(hOv.el('windowSubtimerVal').textContent, '00:01');
  hOv.setNow('2026-11-16T06:30:00+07:00');
  assert.strictEqual(hOv.el('windowSubtimerVal').textContent, '00:00');
  hOv.setNow('2026-11-16T06:30:01+07:00');
  assert.strictEqual(hOv.el('windowSubtimerKicker').textContent, 'RENTANG 90 MENIT · LEWAT');
  assert.strictEqual(hOv.el('windowSubtimerVal').textContent, '+00:01');
  assert.strictEqual(hOv.el('windowSubtimerBox').classList.contains('is-overrun'), true);

  hOv.setNow('2026-11-16T06:40:00+07:00');
  assert.strictEqual(hOv.el('windowSubtimerVal').textContent, '+10:00');
  hOv.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  hOv.click('sabaqFreezeToggleBtn');
  assert.strictEqual(hOv.getState().blockTimers.primary_hifz_step_1.durSecs, 2700);
});

test('19. Daftar Sabqi/Manzil atas untuk <7 Juz & >7 Juz, struktur 3 bagian (Daftar -> Sabaq -> Manzil) & XSS escaping', () => {
  assert.ok(htmlSource.indexOf('id="hifzCorpusSection"') < htmlSource.indexOf('id="sabaqAccordionSection"'));
  assert.ok(htmlSource.indexOf('id="sabaqAccordionSection"') < htmlSource.indexOf('id="manzilAccordionSection"'));
  assert.ok(htmlSource.indexOf('id="detachedSabaqSection"') < htmlSource.indexOf('id="sabaqFreezeSection"'));
  assert.ok(htmlSource.indexOf('id="autoPhaseSection"') < htmlSource.indexOf('id="manzilCycleSection"'));
  assert.ok(htmlSource.indexOf('id="manzilCycleSection"') < htmlSource.indexOf('id="LowVolumeControlsSection"'));

  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  h.engine.setState({
    phaseDay: 1,
    sabaq: { mode: 'one_page', currentPage: 35, subSlot: 0, pagesPerDay: 1, surahNum: 2, startAyah: 220, ayahsPerDay: 10, sundayNewSabaq: false, sabaqCompleted: false },
    sabqiHistory: h.ctx.buildBackfilledSabqiHistory({ mode: 'one_page', currentPage: 35 }, 7)
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');

  const boxHtml = () => h.el('hifzCorpusListBox').children.map((c) => c.innerHTML || c.textContent || '').join(' ');
  assert.ok(boxHtml().includes('Halaman 28'));
  assert.ok(h.el('hifzCorpusHint').textContent.includes('1-7'));

  h.click('btnShowManzilList');
  assert.ok(boxHtml().includes('SIKLUS HARI'));

  h.engine.setState({
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    sabaq: { mode: 'one_page', currentPage: 200 }
  });
  h.engine.syncSettingsDrawerUI();
  assert.ok(boxHtml().includes('JUZ 1'));

  h.click('btnShowSabqiList');
  h.engine.setState({ sabqiHistory: [{ unitShort: '<img src=x onerror=alert(1)>', approxPage: 25, mode: 'one_page' }] });
  h.engine.syncSettingsDrawerUI();
  assert.strictEqual(boxHtml().includes('<img'), false);
  assert.ok(boxHtml().includes('&lt;img'));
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
  h.engine.setState({ sabaq: { mode: 'one_page', currentPage: 25 } });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');

  h.click('priorJuzDropdownBtn');
  h.click('priorJuzCheckbox_29');
  h.click('priorJuzCheckbox_30');
  h.el('inpSabaqPage').value = '48';
  h.el('inpSabaqPage').focus();
  h.window.dispatchEvent({ type: 'pagehide' });
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), [29, 30]);
  assert.strictEqual(h.getState().sabaq.currentPage, 48);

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
  assert.strictEqual(h.getState().sabaq.pagesPerDay, 4);

  h.setInput('selSabaqMode', 'ayah');
  h.el('inpSabaqStartAyah').value = '5';
  h.el('inpSabaqStartAyah').focus();
  h.el('inpSabaqAyahsPerDay').value = '12';
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.getState().sabaq.startAyah, 5);
  assert.strictEqual(h.getState().sabaq.ayahsPerDay, 12);
  assert.strictEqual(h.el('settingsOverlay').classList.contains('hidden'), true);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqApproxPage', '50');
  assert.strictEqual(h.getState().sabaq.surahNum, 3);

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
    const norm = h.ctx.normalizeSabaqState({
      mode: modes[sRand() % modes.length],
      currentPage: vals[sRand() % vals.length],
      subSlot: vals[sRand() % vals.length],
      pagesPerDay: vals[sRand() % vals.length],
      surahNum: vals[sRand() % vals.length],
      startAyah: vals[sRand() % vals.length],
      ayahsPerDay: vals[sRand() % vals.length],
      targetJuz: vals[sRand() % vals.length],
      rangeStartPage: vals[sRand() % vals.length],
      rangeEndPage: vals[sRand() % vals.length]
    });
    assert.ok(norm.rangeStartPage >= 1 && norm.rangeStartPage <= 604);
    assert.ok(norm.rangeEndPage >= norm.rangeStartPage && norm.rangeEndPage <= 604);
    assert.ok(norm.currentPage >= norm.rangeStartPage && norm.currentPage <= norm.rangeEndPage);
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
  const modeSeeds = [
    { mode: 'multi_page', currentPage: 602, pagesPerDay: 4, sabaqCompleted: false },
    { mode: 'one_page', currentPage: 604, sabaqCompleted: false },
    { mode: 'half_page', currentPage: 604, subSlot: 1, sabaqCompleted: false },
    { mode: 'quarter_page', currentPage: 604, subSlot: 3, sabaqCompleted: false },
    { mode: 'ayah', surahNum: 114, startAyah: 1, ayahsPerDay: 10, currentPage: 604, sabaqCompleted: false }
  ];
  for (const seed of modeSeeds) {
    const h = createHifzHarness({
      fixedNowIso: '2026-11-16T21:20:00+07:00',
      initialStorage: {
        [STORAGE_KEY]: {
          schemaVersion: 10,
          completedDate: '2026-11-16',
          phaseDay: 10,
          manzilDawnPassedToday: true,
          sabqiDawnPassedToday: true,
          sabaq: seed
        }
      }
    });
    h.click('gatePassBtn');
    assert.strictEqual(h.getState().sabaq.sabaqCompleted, true);
    assert.strictEqual(h.getState().sabaq.targetCompleted, false);
    if (seed.mode !== 'ayah') {
      assert.strictEqual(h.getState().sabaq.currentPage, 604);
      assert.strictEqual(h.ctx.describeCurrentSabaqUnit(h.getState().sabaq).nextState().currentPage, 604);
    } else {
      assert.strictEqual(h.getState().sabaq.surahNum, 114);
    }
  }

  const hTj = createHifzHarness({
    fixedNowIso: '2026-11-16T21:20:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        manzilDawnPassedToday: true,
        sabqiDawnPassedToday: true,
        sabaq: { mode: 'one_page', targetJuz: 1, rangeStartPage: 1, rangeEndPage: 21, currentPage: 21, targetEndSurahNum: 2, targetEndAyah: 141 }
      }
    }
  });
  hTj.click('gatePassBtn');
  assert.strictEqual(hTj.getState().sabaq.targetCompleted, true);
  assert.strictEqual(hTj.getState().sabaq.sabaqCompleted, false);
  assert.strictEqual(hTj.getState().hifzPhase, 3);
});

test('23. [REGRESI] Penjaga kebocoran halaman parsial ke Manzil, eviksi gatePassBtn & konservasi baris/ayat', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  const partialHist = [0, 1, 2].map((slot) => {
    const d = h.ctx.describeCurrentSabaqUnit({ mode: 'quarter_page', currentPage: 24, subSlot: slot });
    return h.ctx.createSabqiRecord(d);
  });
  const activeQ4 = h.ctx.describeCurrentSabaqUnit({ mode: 'quarter_page', currentPage: 24, subSlot: 3 });
  assert.strictEqual(h.ctx.getMaxGraduatedNewPage(partialHist, activeQ4), 23);
  assert.deepStrictEqual(h.getState().conservedPartialSpans, {});
  h.ctx.syncConservedPartialSpans(partialHist, activeQ4);

  const agedHist = [
    ...partialHist,
    ...[25, 26, 27, 28, 29, 30, 31].map((pg) => ({ unitShort: `Halaman ${pg}`, approxPage: pg, mode: 'one_page' }))
  ].slice(-7);
  const nextDesc = h.ctx.describeCurrentSabaqUnit({ mode: 'one_page', currentPage: 32, subSlot: 0 });
  const span = h.ctx.getPartialPageSpan(agedHist, nextDesc);
  assert.ok(span && span.page === 24 && span.label === 'Baris 1–12');
  assert.strictEqual(h.ctx.getMaxGraduatedNewPage(agedHist, nextDesc), 23);

  const hGate = createHifzHarness({
    fixedNowIso: '2026-11-16T21:20:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        sabaq: { mode: 'quarter_page', currentPage: 24, subSlot: 0, sundayNewSabaq: true },
        sabqiHistory: []
      }
    }
  });
  for (let d = 0; d < 3; d += 1) {
    hGate.setNow(`2026-11-${16 + d}T21:20:00+07:00`);
    passManzilAndSabqiForTest(hGate);
    hGate.click('gatePassBtn');
  }
  hGate.engine.setState({ sabaq: { mode: 'one_page', currentPage: 25, subSlot: 0, sundayNewSabaq: true } });
  for (let d = 0; d < 7; d += 1) {
    hGate.setNow(`2026-11-${19 + d}T21:20:00+07:00`);
    passManzilAndSabqiForTest(hGate);
    hGate.click('gatePassBtn');
  }
  const evSpan = hGate.ctx.getPartialPageSpan(hGate.getState().sabqiHistory, hGate.getState().sabaq);
  assert.ok(evSpan && evSpan.page === 24 && evSpan.label === 'Baris 1–12');
  assert.strictEqual(hGate.ctx.getMaxGraduatedNewPage(hGate.getState().sabqiHistory, hGate.getState().sabaq), 23);

  hGate.engine.setState({
    sabaq: { mode: 'quarter_page', currentPage: 24, subSlot: 3, sundayNewSabaq: true },
    completedBlocksToday: []
  });
  hGate.setNow('2026-11-26T21:20:00+07:00');
  passManzilAndSabqiForTest(hGate);
  hGate.click('gatePassBtn');
  assert.strictEqual(hGate.getState().conservedPartialSpans[24], undefined);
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
  const st = h.getState();
  h.click('primaryActionBtn');
  assert.ok(st.blockTimers.primary_hifz_window);
  h.click('resetTimerBtn');
  assert.strictEqual(st.blockTimers.primary_hifz_window, undefined);

  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnStepChoiceGroup').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'MANZIL SELESAI');
  h.click('dawnStepPassBtn');
  h.advanceMs(1800000);
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SABQI SELESAI');
  h.click('dawnStepPassBtn');
  h.advanceMs(1800000);
  h.click('primaryActionBtn');
  const winStart = st.blockTimers.primary_hifz_window.startedAtMs;

  h.click('resetTimerBtn');
  assert.strictEqual(st.blockTimers.primary_hifz_step_2, undefined);
  assert.strictEqual(st.blockTimers.primary_hifz_window.startedAtMs, winStart);

  h.click('primaryActionBtn');
  const s2Start = st.blockTimers.primary_hifz_step_2.startedAtMs;
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('sabaqFreezeToggleBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(st.sabaqFrozen, true);
  assert.strictEqual(st.primarySubStep, 1);
  assert.strictEqual(st.blockTimers.primary_hifz_step_2, undefined);

  h.click('undoBtn');
  assert.strictEqual(st.sabaqFrozen, false);
  assert.strictEqual(st.primarySubStep, 2);
  assert.strictEqual(st.blockTimers.primary_hifz_step_2.startedAtMs, s2Start);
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

test('26. [REGRESI] Hitung mundur tidur lintas tengah malam, batas bangun 03:30..04:30 & rollover ganti hari', () => {
  for (const [subuhStr, off, expectedHours] of [['03:20', 10, 4.0], ['03:50', 10, 4.5], ['04:45', 15, 5.0]]) {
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
    assert.strictEqual(nightSel.targetSecs, expectedHours * 3600);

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

  h.engine.setState({ phaseDay: 1, priorJuzList: [30], sabaq: { mode: 'one_page', currentPage: 10 }, sabqiHistory: [3, 4, 5, 6, 7, 8, 9].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })) });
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
  h.click('quranCloseBtn');
  assert.strictEqual(h.el('quranReader').classList.contains('hidden'), true);
});

test('29. [AUDIT PROGRESI LANJUTAN & AUTO-ROLLOVER CARRIED-GATE] Cold-Boot 6 Kasus + Matriks 348 Skenario (prevGate x Fase x Maghrib x Subuh x Sabqi x Stop Pengaturan), Kasus Skipped-Maghrib & 10 Hari Gagal Parsial Beruntun', () => {
  // 1a. Verifikasi cold-boot loadState() -> rolloverIfNewDay() pada VM segar untuk 3 prevGate x 2 fase (6 harnesses)
  let coldBootChecks = 0;
  for (const prevGate of [null, 'unlogged_prev', 'failed_prev']) {
    for (const phase of [3, 4]) {
      const isHv = phase === 4;
      const hCold = createHifzHarness({
        fixedNowIso: '2026-11-17T05:10:00+07:00',
        initialStorage: {
          [STORAGE_KEY]: {
            schemaVersion: 10,
            completedDate: '2026-11-16',
            completedBlocksToday: ['primary_hifz'],
            gateResultToday: prevGate,
            phaseDay: 1,
            priorJuzList: isHv ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2],
            lvManzilPage: 1,
            hvNextJuz: 1,
            manzilDawnPassedToday: true,
            sabqiFailedToday: true,
            sabaqFrozen: true,
            sabaqFrozenForNextDay: false,
            sabaq: { mode: 'one_page', currentPage: isHv ? 162 : 43, sundayNewSabaq: true },
            sabqiHistory: [{ unitShort: `Halaman ${isHv ? 161 : 42}`, approxPage: isHv ? 161 : 42, mode: 'one_page', sabqiDays: 6 }],
            customRoutines: []
          }
        }
      });
      const stCold = hCold.getState();
      assert.strictEqual(stCold.completedDate, '2026-11-17');
      assert.strictEqual(stCold.gateResultToday, null);
      assert.strictEqual(stCold.phaseDay, 2);
      assert.strictEqual(isHv ? stCold.hvNextJuz : stCold.lvManzilPage, isHv ? 2 : 11);
      assert.strictEqual(stCold.sabqiHistory.length, 1);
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
    for (const phase of [3, 4]) {
      for (const magOn of [false, true]) {
        const mManOpts = magOn ? ['pass', 'fail', 'skip'] : ['none'];
        for (const dMan of ['pass', 'fail']) {
          for (const dSab of ['pass', 'fail']) {
            for (const mMan of mManOpts) {
              for (const manualStop of [false, true]) {
                const isStopped = dMan === 'fail' || dSab === 'fail' || mMan === 'fail' || manualStop;
                if (!isStopped) continue;

                const isHv = phase === 4;
                const runSinglePath = (useAutoRollover) => {
                  h.setNow('2026-11-16T05:10:00+07:00');
                  h.engine.resetState({
                    schemaVersion: 10,
                    completedDate: '2026-11-16',
                    gateResultToday: prevGate,
                    phaseDay: 1,
                    priorJuzList: isHv ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2],
                    lvMaghribEnabled: !isHv && magOn,
                    lvPace: (!isHv && magOn) ? 20 : 10,
                    lvManzilPage: 1,
                    HighVolumeJuzPerDay: (isHv && magOn) ? 2 : 1,
                    HighVolumeMaghribOn: isHv && magOn,
                    hvNextJuz: 1,
                    sabaq: { mode: 'one_page', currentPage: isHv ? 162 : 43, sundayNewSabaq: true },
                    sabqiHistory: [{ unitShort: `Halaman ${isHv ? 161 : 42}`, approxPage: isHv ? 161 : 42, mode: 'one_page', sabqiDays: 6 }],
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
                assert.strictEqual(stGate.lvManzilPage, stAuto.lvManzilPage);
                assert.strictEqual(stGate.hvNextJuz, stAuto.hvNextJuz);
                assert.deepStrictEqual(stGate.sabqiHistory, stAuto.sabqiHistory);
                assert.strictEqual(stGate.sabaq.currentPage, stAuto.sabaq.currentPage);
                assert.strictEqual(stGate.gateResultToday, null);
                assert.strictEqual(stAuto.gateResultToday, null);
                assert.strictEqual(stGate.sabaqFrozen, manualStop);
                assert.strictEqual(stAuto.sabaqFrozen, manualStop);

                assert.strictEqual(stAuto.phaseDay, expManAdv ? 2 : 1);
                if (isHv) {
                  assert.strictEqual(stAuto.hvNextJuz, expManAdv ? (magOn ? 3 : 2) : 1);
                } else {
                  assert.strictEqual(stAuto.lvManzilPage, expManAdv ? (magOn ? 21 : 11) : 1);
                }
                assert.strictEqual(stAuto.sabqiHistory.length, expSabAged ? 0 : 1);
                assert.strictEqual(stAuto.sabaq.currentPage, startPage);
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
          priorJuzList: [1, 2],
          lvMaghribEnabled: true,
          lvPace: 20,
          lvManzilPage: 1,
          sabaq: { mode: 'one_page', currentPage: 43, sundayNewSabaq: true },
          sabqiHistory: [{ unitShort: 'Halaman 42', approxPage: 42, mode: 'one_page', sabqiDays: 6 }],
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
    assert.strictEqual(st.lvManzilPage, 1);
    assert.strictEqual(st.phaseDay, 1);
    assert.strictEqual(st.sabaq.currentPage, 43);
    if (useAuto) {
      assert.strictEqual(st.gateResultToday, 'unlogged_prev');
      assert.strictEqual(st.sabqiHistory.length, 1);
    } else {
      assert.strictEqual(st.gateResultToday, null);
      assert.strictEqual(st.sabqiHistory.length, 0);
    }
  }

  // 3. Simulasi 10 hari berturut-turut dengan kegagalan berulang (quarter_page + parsial + failed_prev + unlogged_prev):
  // memastikan item baru tidak pernah lulus prematur <7 hari & konservasi parsial terjaga ketat
  const hSeq = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 1,
        priorJuzList: [],
        lvManzilPage: 1,
        sabaq: { mode: 'quarter_page', currentPage: 15, subSlot: 0, sundayNewSabaq: true },
        sabqiHistory: [
          { unitShort: 'Halaman 13', approxPage: 13, mode: 'one_page', sabqiDays: 5 },
          { unitShort: 'Halaman 14', approxPage: 14, mode: 'one_page', sabqiDays: 4 }
        ],
        customRoutines: []
      }
    }
  });
  const day0Ms = new Date('2026-11-16T05:10:00+07:00').getTime();
  // Pola: lulus Q1, gagal Sabaq (failed_prev), auto-rollover Sabqi gagal setelah failed_prev, lulus Q2, gagal Manzil (auto-rollover), lulus Q3, dll.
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
  // Pada akhir 10 hari: 5 hari sabaq_pass menyelesaikan Hal. 15 seluruhnya (Q1..Q4) + Hal. 16 Q1 (Baris 1-4); Hal. 13, 14 & 15Q1 lulus; sisa 4 item (15Q2..16Q1) di Sabqi
  assert.strictEqual(finalSt.sabaq.currentPage, 16);
  assert.strictEqual(finalSt.sabaq.subSlot, 1);
  assert.strictEqual(finalSt.sabqiHistory.length, 4);
  assert.strictEqual(finalSt.conservedPartialSpans[15], undefined);
  assert.ok(finalSt.sabqiHistory.every((x) => x.sabqiDays >= 0 && x.sabqiDays <= 6));
  const finalPool = hSeq.ctx.getLVManzilContext().pool;
  assert.ok(finalPool.includes(13) && finalPool.includes(14));
  assert.strictEqual(finalPool.includes(15), false);

  // 4. Matriks 12 skenario Sabqi tak tersentuh hingga 21:40 (Manzil Subuh x Manzil Maghrib x Fase 3/4 x manualStop)
  // memastikan gerbang 21:40 selalu memblokir evaluasi Sabaq & tidak pernah meluluskan Sabqi tanpa SABQI SELESAI.
  let untouchedSabqiChecks = 0;
  for (const phase of [3, 4]) {
    for (const dMan of ['pass', 'fail']) {
      for (const magMode of ['none', 'pass', 'fail']) {
        const isHv = phase === 4;
        const magOn = magMode !== 'none';
        h.setNow('2026-11-16T05:10:00+07:00');
        h.engine.resetState({
          schemaVersion: 10,
          completedDate: '2026-11-16',
          phaseDay: 1,
          priorJuzList: isHv ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2],
          lvMaghribEnabled: !isHv && magOn,
          lvPace: (!isHv && magOn) ? 20 : 10,
          lvManzilPage: 1,
          HighVolumeJuzPerDay: (isHv && magOn) ? 2 : 1,
          HighVolumeMaghribOn: isHv && magOn,
          hvNextJuz: 1,
          sabaq: { mode: 'one_page', currentPage: isHv ? 162 : 43, sundayNewSabaq: true },
          sabqiHistory: [{ unitShort: `Halaman ${isHv ? 161 : 42}`, approxPage: isHv ? 161 : 42, mode: 'one_page', sabqiDays: 6 }],
          customRoutines: []
        });
        h.click('primaryActionBtn');
        h.click(dMan === 'pass' ? 'dawnStepPassBtn' : 'dawnStepRepeatBtn');
        // Biarkan Sabqi di Langkah 1 tak tersentuh; uji pula bila Maghrib Manzil dijalankan pukul 18:35
        if (magOn) {
          h.setNow('2026-11-16T18:35:00+07:00');
          // Catatan: karena primary_hifz masih aktif hingga 21:15 dan isFlexible, Maghrib tetap terschedule atau primary_hifz;
          // simulasikan status hasil Maghrib Manzil langsung pada waktu shalat Maghrib.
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
        assert.strictEqual(stU.phaseDay, manzilAllPass ? 2 : 1);
        assert.strictEqual(stU.sabqiHistory.length, 1);
        assert.strictEqual(stU.sabqiHistory[0].sabqiDays, 6);
        assert.strictEqual(stU.sabaq.currentPage, isHv ? 162 : 43);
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
    lvManzilPage: 92,
    sabaq: { mode: 'quarter_page', currentPage: 102, subSlot: 1 },
    sabqiHistory: [
      { mode: 'quarter_page', approxPage: 101, startLine: 1, endLine: 4, subSlot: 0 },
      { mode: 'quarter_page', approxPage: 102, startLine: 1, endLine: 4, subSlot: 0 }
    ]
  });
  const rx = h.engine.getPrescription(3, 1, h.now());
  assert.strictEqual(rx.phase, 3);
  assert.strictEqual(rx.steps[0].spans.length, 2);
  assert.strictEqual(rx.steps[0].spans[0].startText, 'Hal. 92 Baris 1');
  // [FIX-SABQI-OVERLAP] Hal. 101 Baris 1-4 masih berada di sabqiHistory sehingga tidak ikut masuk ke Manzil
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
    sabaq: { mode: 'one_page', targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, currentPage: 590, targetEndSurahNum: 114, targetEndAyah: 6 },
    sabqiHistory: h.ctx.buildBackfilledSabqiHistory({ mode: 'one_page', targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, currentPage: 590 }, 7)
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
   const sB = h.ctx.extractSabqiUnitBound({ mode: 'ayah', approxPage: pg, segments: [{ surahNum: first.s, startAyah: first.a, endAyah: first.a }] }, true);
    const eB = h.ctx.extractSabqiUnitBound({ mode: 'ayah', approxPage: pg, segments: [{ surahNum: last.s, startAyah: last.a, endAyah: last.a }] }, false);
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

  // Auto-flush inpSabaqRangeStart, inpSabaqRangeEnd, & inpSabaqEndAyah (BUG-03)
  h.el('inpSabaqRangeStart').focus();
  h.el('inpSabaqRangeStart').value = '10';
  h.window.dispatchEvent({ type: 'pagehide' });
  assert.strictEqual(h.getState().sabaq.rangeStartPage, 10);

  h.el('inpSabaqRangeEnd').focus();
  h.el('inpSabaqRangeEnd').value = '40';
  h.document.visibilityState = 'hidden';
  h.document.dispatchEvent({ type: 'visibilitychange' });
  assert.strictEqual(h.getState().sabaq.rangeEndPage, 40);
  h.document.visibilityState = 'visible';

  h.setInput('selSabaqMode', 'ayah');
  h.el('inpSabaqEndAyah').focus();
  h.el('inpSabaqEndAyah').value = '150';
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.getState().sabaq.targetEndAyah, 150);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.el('inpSabaqEndAyah').focus();
  h.el('inpSabaqEndAyah').value = '4';
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  assert.strictEqual(h.getState().sabaq.targetEndAyah, 150);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');

  // Shrink & expand inpSabaqRangeEnd preserves surah clamp & Sabqi retention (BUG-05a)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'one_page', targetJuz: 0, rangeStartPage: 1, rangeEndPage: 604, currentPage: 100, surahNum: 4, startAyah: 1, subSlot: 2 }
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeEnd', '50');
  assert.strictEqual(h.getState().sabaq.currentPage, 50);
  assert.strictEqual(h.getState().sabaq.surahNum, 3);
  assert.strictEqual(h.getState().sabaq.startAyah, 1);
  assert.strictEqual(h.getState().sabaq.subSlot, 0);

  h.engine.setState({
    sabaq: { mode: 'one_page', targetJuz: 0, rangeStartPage: 1, rangeEndPage: 50, currentPage: 30, surahNum: 2, startAyah: 191 },
    sabqiHistory: [
      { unitShort: 'Halaman 28', approxPage: 28, mode: 'one_page' },
      { unitShort: 'Halaman 29', approxPage: 29, mode: 'one_page' }
    ]
  });
  h.setInput('inpSabaqRangeEnd', '100');
  assert.strictEqual(h.getState().sabaq.rangeEndPage, 100);
  assert.strictEqual(h.getState().sabqiHistory.length, 2);

  // selSabaqEndSurah defaults to full surah ayahs & rejects targetEnd < active position (BUG-05b/c)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'ayah', surahNum: 2, startAyah: 50, targetStartSurahNum: 1, targetStartAyah: 1, targetEndSurahNum: 114, targetEndAyah: 6, currentPage: 8 }
  });
  h.engine.syncSettingsDrawerUI();
  h.setInput('selSabaqEndSurah', '2');
  assert.strictEqual(h.getState().sabaq.targetEndSurahNum, 2);
  assert.strictEqual(h.getState().sabaq.targetEndAyah, 286);

  h.setInput('inpSabaqStartAyah', '100');
  h.setInput('inpSabaqEndAyah', '50');
  assert.strictEqual(h.getState().sabaq.targetEndAyah, 286);
  assert.match(h.el('drawerFeedback').textContent, /AYAT AKHIR HARUS SETELAH/);

  // selSabaqSurah inside Juz 30 preserves targetJuz & rangeStartPage (BUG-05d)
  h.setInput('selSabaqTargetJuz', '30');
  h.setInput('selSabaqMode', 'ayah');
  h.setInput('selSabaqSurah', '80');
  assert.strictEqual(h.getState().sabaq.targetJuz, 30);
  assert.strictEqual(h.getState().sabaq.rangeStartPage, 582);
  assert.strictEqual(h.getState().sabaq.targetStartSurahNum, 78);
  assert.strictEqual(h.getState().sabaq.surahNum, 80);
  assert.strictEqual(h.getState().sabaq.currentPage, 585);

  // computeModeSwitchPatch preserves targetCompleted, targetStart*, & recalculates page (BUG-04a/b/c)
  const p4a = h.ctx.computeModeSwitchPatch(h.ctx.normalizeSabaqState({ mode: 'one_page', targetJuz: 1, rangeStartPage: 1, rangeEndPage: 21, currentPage: 21, targetCompleted: true }), 'half_page');
  assert.strictEqual(p4a.targetCompleted, true);
  assert.strictEqual(p4a.currentPage, 21);

  const p4b = h.ctx.computeModeSwitchPatch(h.ctx.normalizeSabaqState({ mode: 'one_page', targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, currentPage: 590, targetStartSurahNum: 78, targetStartAyah: 1, targetEndSurahNum: 114, targetEndAyah: 6 }), 'ayah');
  assert.strictEqual(p4b.targetStartSurahNum, undefined);
  assert.strictEqual(p4b.surahNum, 84);
  assert.strictEqual(p4b.startAyah, 25);

  const p4c = h.ctx.computeModeSwitchPatch(h.ctx.normalizeSabaqState({ mode: 'ayah', surahNum: 18, startAyah: 1, currentPage: 1 }), 'one_page');
  assert.strictEqual(p4c.currentPage, 293);

  // inpSabaqApproxPage clears targetCompleted (BUG-18)
  h.engine.setState({ sabaq: { mode: 'ayah', surahNum: 114, startAyah: 6, currentPage: 604, targetCompleted: true } });
  h.setInput('inpSabaqApproxPage', '604');
  assert.strictEqual(h.getState().sabaq.targetCompleted, false);

  // Target-completion end expansion advances past finished unit (BUG-20)
  h.engine.setState({ sabaq: { mode: 'one_page', targetJuz: 1, rangeStartPage: 1, rangeEndPage: 21, currentPage: 21, targetCompleted: true } });
  h.setInput('inpSabaqRangeEnd', '41');
  assert.strictEqual(h.getState().sabaq.currentPage, 22);
  assert.strictEqual(h.getState().sabaq.targetCompleted, false);

  h.engine.setState({ sabaq: { mode: 'ayah', surahNum: 2, startAyah: 141, targetStartSurahNum: 1, targetStartAyah: 1, targetEndSurahNum: 2, targetEndAyah: 141, currentPage: 21, targetCompleted: true } });
  h.setInput('inpSabaqEndAyah', '252');
  assert.strictEqual(h.getState().sabaq.surahNum, 2);
  assert.strictEqual(h.getState().sabaq.startAyah, 142);
  assert.strictEqual(h.getState().sabaq.targetCompleted, false);

  // inpSabaqPage jump resets subSlot to 0 & normalizeSabaqState ayah infers currentPage (BUG-26, BUG-27)
  h.engine.setState({ sabaq: { mode: 'quarter_page', rangeStartPage: 1, rangeEndPage: 604, currentPage: 20, subSlot: 2 } });
  h.setInput('inpSabaqPage', '25');
  assert.strictEqual(h.getState().sabaq.subSlot, 0);
  const normKahf = h.ctx.normalizeSabaqState({ mode: 'ayah', surahNum: 18, startAyah: 1 });
  assert.strictEqual(normKahf.currentPage, 293);
  assert.strictEqual(normKahf.targetStartSurahNum, 1);
  assert.strictEqual(normKahf.targetStartAyah, 1);
});

test('32. [REGRESI BUG-01, BUG-02] Custom Select Popover (#customSelectPopover), Sync 2-Arah & Viewport Flip', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');

  h.pickCustomSelect('selSabaqMode', 'quarter_page');
  assert.strictEqual(h.getState().sabaq.mode, 'quarter_page');

  h.engine.setState({ sabaq: { mode: 'quarter_page', currentPage: 5, subSlot: 2 } });
  h.engine.syncSettingsDrawerUI();
  assert.strictEqual(h.el('selSabaqQuarterSlot').value, '2');
  assert.strictEqual(h.el('selSabaqQuarterSlot')._cselectTrigger.querySelector('.cselect-trigger-text').textContent, 'Baris 9–12');

  h.pickCustomSelect('selSabaqQuarterSlot', '3');
  assert.strictEqual(h.getState().sabaq.subSlot, 3);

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
});

test('33. [REGRESI BUG-06, BUG-07, BUG-13, BUG-15, BUG-17] Sabqi Lintas Mode, Partial Prior-Juz, Scope Range & Multi-Page Ayah', () => {
  let h = createHifzHarness({
    fixedNowIso: '2026-11-16T21:20:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        sabaq: { mode: 'quarter_page', currentPage: 24, subSlot: 0, sundayNewSabaq: true },
        sabqiHistory: []
      }
    }
  });
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  h.engine.setState({ sabaq: { mode: 'half_page', currentPage: 25, subSlot: 0, sundayNewSabaq: true } });
  h.setNow('2026-11-17T21:20:00+07:00');
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  h.engine.setState({ sabaq: { mode: 'one_page', currentPage: 26, subSlot: 0, sundayNewSabaq: true } });
  h.setNow('2026-11-18T21:20:00+07:00');
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  h = h.reload();
  assert.strictEqual(h.getState().sabqiHistory.length, 3);
  assert.strictEqual(h.getState().sabqiHistory[0].mode, 'quarter_page');

  // Phase 3 partial inclusion when priorJuzList=[30] & maxGrad=0 (BUG-07)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [30],
    lvManzilPage: 582,
    sabaq: { mode: 'one_page', currentPage: 3, sundayNewSabaq: true },
    sabqiHistory: [
      { mode: 'one_page', approxPage: 2 }
    ],
    conservedPartialSpans: {
      1: { page: 1, startLine: 2, endLine: 5, from: null, to: null, label: 'Baris 2–5' }
    }
  });
  const rxPartial = h.engine.getPrescription(3, 1, h.now());
  assert.ok(rxPartial.steps[0].cue.includes('halaman 1') || rxPartial.steps[0].target.includes('halaman 1'));

  // getPartialPageSpan scopes conservedPages to rangeStartPage (BUG-13)
  h.engine.setState({
    conservedPartialSpans: {
      5: { page: 5, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' },
      585: { page: 585, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' }
    },
    sabaq: { mode: 'one_page', targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, currentPage: 587 },
    sabqiHistory: [{ unitShort: 'Halaman 586', approxPage: 586, mode: 'one_page' }]
  });
  const scopedSpan = h.ctx.getPartialPageSpan(h.getState().sabqiHistory, h.getState().sabaq);
  assert.ok(scopedSpan && scopedSpan.page === 585);

  // Multi-page ayah item eviction conserves endPg 603 up to page start 109:1 (BUG-15)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'ayah', surahNum: 106, startAyah: 1, ayahsPerDay: 25, sundayNewSabaq: true },
    sabqiHistory: [],
    conservedPartialSpans: {}
  });
  h.setNow('2026-11-16T21:20:00+07:00');
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  h.engine.setState({ sabaq: { mode: 'one_page', currentPage: 604, sundayNewSabaq: true } });
  for (let d = 0; d < 7; d += 1) {
    h.setNow(`2026-11-${17 + d}T21:20:00+07:00`);
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
  }
  const end603 = h.ctx.getPartialPageSpan(h.getState().sabqiHistory, h.getState().sabaq);
  assert.strictEqual(h.getState().conservedPartialSpans[602], undefined);
  assert.ok(end603 && end603.page === 603 && end603.label === 'Al-Kafirun 109:1 → Al-Masad 111:2');

  // Pace change preserves conservedPartialSpans & custom targetStart scopes ayah probe & backfill (BUG-21, BUG-23, BUG-24)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'ayah', surahNum: 78, startAyah: 5, targetStartSurahNum: 78, targetStartAyah: 1, targetEndSurahNum: 114, targetEndAyah: 6, targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, ayahsPerDay: 10, currentPage: 582 },
    conservedPartialSpans: { 582: { page: 582, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' } }
  });
  const j30Backfill = h.ctx.buildBackfilledSabqiHistory(h.getState().sabaq, 7);
  assert.strictEqual(j30Backfill.length, 1);
  assert.ok(j30Backfill[0].unitShort.includes("78:1–4"));
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqAyahsPerDay', '12');
  assert.ok(h.getState().conservedPartialSpans[582]);

  // Corpus Sabqi list matches getValidSabqiHistory scope (BUG-17)
  h.engine.setState({
    sabaq: { mode: 'one_page', targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, currentPage: 586 },
    sabqiHistory: [
      { unitShort: 'Halaman 5', approxPage: 5, mode: 'one_page' },
      { unitShort: 'Halaman 585', approxPage: 585, mode: 'one_page' }
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('btnShowSabqiList');
  const htmlList = h.el('hifzCorpusListBox').children.map((c) => c.innerHTML).join(' ');
  assert.strictEqual(htmlList.includes('Halaman 5<'), false);
  assert.ok(htmlList.includes('Halaman 585'));

  // BUG-23 fallback loop in getPartialPageSpan & handleGateDecision eviction respects custom targetStart
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'ayah', surahNum: 112, startAyah: 1, targetStartSurahNum: 111, targetStartAyah: 3, targetEndSurahNum: 114, targetEndAyah: 6, rangeStartPage: 603, rangeEndPage: 604, currentPage: 604 },
    sabqiHistory: [{ mode: 'ayah', approxPage: 603, segments: [{ surahNum: 111, startAyah: 3, endAyah: 5 }] }],
    conservedPartialSpans: {}
  });
  assert.strictEqual(h.ctx.getPartialPageSpan(h.getState().sabqiHistory, h.getState().sabaq), null);

  h.engine.setState({
    sabaq: { mode: 'ayah', surahNum: 112, startAyah: 1, targetStartSurahNum: 111, targetStartAyah: 1, targetEndSurahNum: 114, targetEndAyah: 6, rangeStartPage: 603, rangeEndPage: 604, currentPage: 604 }
  });
  const scopedFallback = h.ctx.getPartialPageSpan(h.getState().sabqiHistory, h.getState().sabaq);
  assert.ok(scopedFallback && scopedFallback.page === 603 && scopedFallback.label === 'Al-Masad 111:1–2');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'ayah', surahNum: 111, startAyah: 1, targetStartSurahNum: 111, targetStartAyah: 1, targetEndSurahNum: 114, targetEndAyah: 6, rangeStartPage: 603, rangeEndPage: 604, ayahsPerDay: 2, currentPage: 603, sundayNewSabaq: true },
    sabqiHistory: [],
    conservedPartialSpans: {}
  });
  h.setNow('2026-11-16T21:20:00+07:00');
  h.click('gatePassBtn');
  h.engine.setState({ sabaq: { mode: 'one_page', targetStartSurahNum: 111, targetStartAyah: 1, targetEndSurahNum: 114, targetEndAyah: 6, rangeStartPage: 603, rangeEndPage: 604, currentPage: 604, sundayNewSabaq: true } });
  for (let d = 0; d < 7; d += 1) {
    h.setNow(`2026-11-${17 + d}T21:20:00+07:00`);
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
  }
  const evScoped = h.ctx.getPartialPageSpan(h.getState().sabqiHistory, h.getState().sabaq);
  assert.ok(evScoped && evScoped.page === 603 && evScoped.label === 'Al-Masad 111:1–2');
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
  const partialImport = JSON.stringify({
    schemaVersion: 10,
    hifzProgress: {
      phaseDay: 1,
      sabaq: { mode: 'one_page', rangeStartPage: 50, rangeEndPage: 10, currentPage: 10 },
      sabqiHistory: [],
      HighVolumeJuzPerDay: 2,
      HighVolumeMaghribOn: false
    }
  });
  fi.files = [{ _text: partialImport }];
  fi.dispatchEvent({ type: 'change', target: fi });

  const st = h.getState();
  assert.deepStrictEqual(st.conservedPartialSpans, {});
  assert.deepStrictEqual(Array.from(st.undoStack), []);
  assert.deepStrictEqual(Array.from(st.completedBlocksToday), []);
  assert.deepStrictEqual(st.blockTimers, {});
  assert.strictEqual(st.gateResultToday, null);
  assert.strictEqual(st.HighVolumeMaghribOn, true);
  assert.ok(st.sabaq.rangeEndPage >= st.sabaq.rangeStartPage);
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

  // Invalid jump stays inside search modal with visible feedback; valid jump 2,147 closes modal & renders Page 23
  hErr.click('quranHeaderSearchBtn');
  hErr.el('quranJumpInput').value = 'h999';
  hErr.click('quranJumpBtn');
  assert.strictEqual(hErr.el('quranSearchOverlay').classList.contains('hidden'), false);
  assert.strictEqual(hErr.el('quranSearchFeedback').classList.contains('hidden'), false);
  assert.match(hErr.el('quranSearchFeedback').textContent, /1 sampai 604/);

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
        hvNextJuz: null,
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

  const rxTomorrow = h.engine.getPrescription(4, 1, h.now(), 1);
  assert.strictEqual(rxTomorrow.hvRange.firstJuz, 2);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.strictEqual(h.el('autoPhaseProgressText').textContent, '301 HALAMAN HAFALAN');
});

test('38. Android Bridge Lengkap, Live Theme Listener & Micro-Fuzzer Range/Popover', () => {
  const bridgeCalls = [];
  let gpsCalls = 0;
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
      updateLockScreen: () => {}
    }
  });
  h.flushTimeouts(500);
  assert.strictEqual(gpsCalls, 1);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  assert.strictEqual(h.el('toggleLockScreenSurfaceBtn').textContent, 'TAMPIL DI LAYAR KUNCI · NONAKTIF');
  h.click('toggleLockScreenSurfaceBtn');
  h.click('openOverlaySettingsBtn');
  h.click('openDeviceDateTimeSettingsBtn');
  h.click('openNotificationSettingsBtn');
  h.click('exportScheduleBtn');
  assert.ok(bridgeCalls.some((c) => c[0] === 'lockscreen' && c[1] === true));
  assert.ok(bridgeCalls.some((c) => c[0] === 'overlay'));
  assert.ok(bridgeCalls.some((c) => c[0] === 'datetime'));
  assert.ok(bridgeCalls.some((c) => c[0] === 'notif'));
  assert.ok(bridgeCalls.some((c) => c[0] === 'saveJson' && c[2] === true));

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
    } else if (act === 3 && hWeb.getState().sabaq.mode === 'ayah') {
      const cur = hWeb.getState().sabaq;
      const maxS = Math.min(114, cur.surahNum + 2);
      hWeb.setInput('selSabaqEndSurah', String(maxS));
      hWeb.setInput('inpSabaqEndAyah', String(hWeb.ctx.getSurahByNumber(maxS).ayahs));
    } else if (hWeb.getState().sabaq.mode === 'quarter_page') {
      hWeb.pickCustomSelect('selSabaqQuarterSlot', String(rInt(0, 3)));
    }
    const s = hWeb.getState().sabaq;
    assert.ok(s.rangeStartPage >= 1 && s.rangeEndPage <= 604 && s.rangeStartPage <= s.rangeEndPage);
    assert.ok(s.currentPage >= s.rangeStartPage && s.currentPage <= s.rangeEndPage);
    assert.ok(hWeb.engine.getSelection(hWeb.now()).targetSecs >= 0);
  }
});

test('39. [REGRESI BUG-28..BUG-34] Normalizer Sync, Partial Sebelum Full Lulus, Slot Unblock, Expand/Unchanged Bounds & Preview Auto-Thaw', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });

  // BUG-28: normalizeSabaqState partial range + inferred bounds + ayah clamping
  const n1 = h.ctx.normalizeSabaqState({ mode: 'one_page', targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, currentPage: 590 });
  assert.strictEqual(n1.targetStartSurahNum, 78);
  assert.strictEqual(n1.targetStartAyah, 1);
  assert.strictEqual(n1.targetEndSurahNum, 114);
  assert.strictEqual(n1.targetEndAyah, 6);

  const n2 = h.ctx.normalizeSabaqState({ mode: 'one_page', rangeStartPage: 1, rangeEndPage: 21, currentPage: 10 });
  assert.strictEqual(n2.targetEndSurahNum, 2);
  assert.strictEqual(n2.targetEndAyah, 141);

  const n3 = h.ctx.normalizeSabaqState({ mode: 'ayah', surahNum: 2, startAyah: 200, targetStartSurahNum: 2, targetStartAyah: 142, targetEndSurahNum: 2, targetEndAyah: 252 });
  assert.strictEqual(n3.rangeStartPage, 22);
  assert.strictEqual(n3.rangeEndPage, 41);
  assert.strictEqual(n3.currentPage, 31);

  const n4 = h.ctx.normalizeSabaqState({ mode: 'ayah', surahNum: 1, startAyah: 1, targetStartSurahNum: 78, targetStartAyah: 1, targetEndSurahNum: 114, targetEndAyah: 6, rangeStartPage: 582, rangeEndPage: 604 });
  assert.strictEqual(n4.surahNum, 78);
  assert.strictEqual(n4.startAyah, 1);
  assert.strictEqual(n4.currentPage, 582);

  // BUG-29a: getOldestSabqiPage range floor & rangeStartPage narrowing prunes stale Sabqi
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'one_page', rangeStartPage: 1, rangeEndPage: 604, currentPage: 15 },
    sabqiHistory: [8, 9, 10, 11, 12, 13, 14].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' }))
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeStart', '12');
  assert.strictEqual(h.getState().sabqiHistory.length, 3);
  assert.strictEqual(h.ctx.getOldestSabqiPage([{ approxPage: 11 }, { approxPage: 12 }], 15, 12), 12);

  // BUG-29b: Earlier partial page (1) does not block full graduated pages 2..10 (Phase 3) or 2..143 (Phase 4)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'one_page', rangeStartPage: 1, rangeEndPage: 604, currentPage: 18 },
    sabqiHistory: [11, 12, 13, 14, 15, 16, 17].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
    conservedPartialSpans: { 1: { page: 1, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' } }
  });
  assert.deepStrictEqual(Array.from(h.ctx.getLVManzilContext().pool), [2, 3, 4, 5, 6, 7, 8, 9, 10]);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'one_page', rangeStartPage: 1, rangeEndPage: 604, currentPage: 151 },
    sabqiHistory: [144, 145, 146, 147, 148, 149, 150].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
    conservedPartialSpans: { 1: { page: 1, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' } }
  });
  assert.strictEqual(h.getState().hifzPhase, 4);
  const rxHv = h.engine.getPrescription(4, 1, h.now());
  assert.strictEqual(rxHv.hvRange.spans.length, 2);
  assert.strictEqual(rxHv.hvRange.spans[0].startText, 'Hal. 1 Baris 1');
  assert.strictEqual(rxHv.hvRange.spans[0].finishText, 'Hal. 1 Baris 4');
  assert.strictEqual(rxHv.hvRange.spans[1].startText, 'Hal. 2 Baris 1');
  assert.strictEqual(rxHv.hvRange.spans[1].finishText, 'Hal. 21 Baris 15');

  // BUG-30: selSabaqQuarterSlot unlocks completed targets
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'quarter_page', targetJuz: 1, rangeStartPage: 1, rangeEndPage: 21, currentPage: 21, subSlot: 0, targetCompleted: true }
  });
  h.engine.syncSettingsDrawerUI();
  h.pickCustomSelect('selSabaqQuarterSlot', '1');
  assert.strictEqual(h.getState().sabaq.subSlot, 1);
  assert.strictEqual(h.getState().sabaq.targetCompleted, false);

  // BUG-31a/b: Backward rangeStart expansion unlocks targetCompleted; unchanged end preserves it
  h.engine.setState({ sabaq: { mode: 'one_page', targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, currentPage: 604, targetCompleted: true } });
  h.setInput('inpSabaqRangeStart', '562');
  assert.strictEqual(h.getState().sabaq.currentPage, 562);
  assert.strictEqual(h.getState().sabaq.targetCompleted, false);

  h.engine.setState({ sabaq: { mode: 'ayah', surahNum: 2, startAyah: 141, targetStartSurahNum: 1, targetStartAyah: 1, targetEndSurahNum: 2, targetEndAyah: 141, rangeStartPage: 1, rangeEndPage: 21, currentPage: 21, targetCompleted: true } });
  h.engine.syncSettingsDrawerUI();
  h.setInput('selSabaqEndSurah', '2');
  h.setInput('inpSabaqEndAyah', '141');
  assert.strictEqual(h.getState().sabaq.targetCompleted, true);

  // BUG-32: inpSabaqApproxPage keeps fallback inside [targetStart, targetEnd]
  h.engine.setState({ sabaq: { mode: 'ayah', surahNum: 2, startAyah: 150, targetStartSurahNum: 2, targetStartAyah: 142, targetEndSurahNum: 2, targetEndAyah: 252, rangeStartPage: 1, rangeEndPage: 41, currentPage: 23 } });
  h.setInput('inpSabaqApproxPage', '10');
  assert.strictEqual(h.getState().sabaq.startAyah, 142);

  // BUG-33: getValidSabqiHistory filters same-page future ayah items in ayah mode
  const filteredSamePg = h.ctx.getValidSabqiHistory([
    { mode: 'ayah', approxPage: 23, segments: [{ surahNum: 2, startAyah: 142, endAyah: 145 }] },
    { mode: 'ayah', approxPage: 23, segments: [{ surahNum: 2, startAyah: 148, endAyah: 150 }] }
  ], { mode: 'ayah', surahNum: 2, startAyah: 146, currentPage: 23, targetStartSurahNum: 2, targetStartAyah: 142, rangeStartPage: 22, rangeEndPage: 41 });
  assert.strictEqual(filteredSamePg.length, 1);
  assert.ok(filteredSamePg[0].unitShort.includes('2:142–145'));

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
    lvManzilPage: 11,
    sabaq: { mode: 'half_page', currentPage: 22, subSlot: 0 },
    sabqiHistory: [
      ...[16, 17, 18, 19, 20, 21].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' }))
    ],
    conservedPartialSpans: {
      15: { page: 15, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' }
    }
  });
  const rxScr = h.engine.getPrescription(3, 2, h.now());
  assert.deepStrictEqual(Array.from(rxScr.manzilSlice.pages), [11, 12, 13, 14]);
  assert.strictEqual(rxScr.manzilSlice.nextPage, 1);
  assert.strictEqual(rxScr.steps[0].label, '1. MANZIL (4 HALAMAN)');
  assert.strictEqual(rxScr.steps[0].startText, 'Hal. 11 Baris 1');
  assert.strictEqual(rxScr.steps[0].finishText, 'Hal. 15 Baris 8');
  assert.strictEqual(rxScr.steps[0].cue, '');

  // Verify 22:05 sleep preview when lvManzilPage=1:
  // belum lulus Manzil Subuh -> tetap di Hal. 1–10; setelah Manzil Subuh lulus -> maju ke Day 2/2 (Hal. 11–15)
  h.engine.setState({ lvManzilPage: 1, manzilDawnPassedToday: false });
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
  assert.strictEqual(h.getState().lvManzilPage, 11);
  h.click('incDayBtn');
  assert.strictEqual(h.getState().lvManzilPage, 1);

  for (let maxG = 1; maxG <= 141; maxG += 1) {
    for (const pace of [10, 20]) {
      const pool = Array.from({ length: maxG }, (_, i) => i + 1);
      const cycleDays = Math.ceil(pool.length / pace);
      h.engine.setState({
        priorJuzList: [],
        lvMaghribEnabled: pace === 20,
        lvPace: pace,
        lvManzilPage: 1,
        sabaq: { mode: 'one_page', currentPage: maxG + 8 },
        sabqiHistory: Array.from({ length: 7 }, (_, i) => ({ unitShort: `Halaman ${maxG + 1 + i}`, approxPage: maxG + 1 + i, mode: 'one_page' }))
      });
      const ctx = h.ctx.getLVManzilContext();
      const fwd = [];
      for (let d = 0; d < cycleDays; d += 1) {
        const sl = h.ctx.getLVManzilSlice(ctx, h.getState().lvManzilPage, 0, pace);
        assert.ok(sl.startPage <= sl.endPage);
        assert.strictEqual(sl.passNo, d + 1);
        fwd.push(h.getState().lvManzilPage);
        h.ctx.advanceLowVolumeManzilCursor();
      }
      assert.strictEqual(h.getState().lvManzilPage, 1);
      const rev = [];
      for (let d = 0; d < cycleDays; d += 1) {
        h.ctx.shiftLowVolumeManzilCursor(-1);
        rev.push(h.getState().lvManzilPage);
      }
      assert.deepStrictEqual(rev.reverse(), fwd);
    }
  }

  // BUG-35d: Intended guard disables pace 20 while Maghrib is off; enabling Maghrib unlocks & aligns lvManzilPage 11->1
  const btnPace20 = h.document.querySelectorAll('.lvpace-opt').find((b) => b.getAttribute('data-lvpace') === '20');
  assert.strictEqual(btnPace20.disabled, true);
  h.engine.setState({
    priorJuzList: [],
    lvMaghribEnabled: false,
    lvPace: 10,
    lvManzilPage: 11,
    sabaq: { mode: 'one_page', currentPage: 33 },
    sabqiHistory: [26, 27, 28, 29, 30, 31, 32].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' }))
  });
  h.click('lvMaghribToggle');
  assert.strictEqual(btnPace20.disabled, false);
  h.clickSelector('.lvpace-opt', (b) => b.getAttribute('data-lvpace') === '20');
  assert.strictEqual(h.getState().lvManzilPage, 1);

  // BUG-39a: Adding earlier priorJuz [1, 30] snaps cursor 582 -> 21 to match Daftar Manzil Day 3/5
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [30],
    lvPace: 10,
    lvMaghribEnabled: false,
    lvManzilPage: 582,
    sabaq: { mode: 'one_page', currentPage: 1 }
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('priorJuzDropdownBtn');
  h.click('priorJuzCheckbox_1');
  h.click('priorJuzDropdownBtn');
  assert.strictEqual(h.getState().lvManzilPage, 21);
  const rx39a = h.engine.getPrescription(3, 1, h.now());
  assert.deepStrictEqual(Array.from(rx39a.manzilSlice.pages), [21, 582, 583, 584, 585, 586, 587, 588, 589, 590]);

  // BUG-39b: 141-day progression with priorJuzList=[30] keeps Main Screen & Daftar Manzil 100% synchronized
  for (const pace of [10, 20]) {
    h.engine.resetState({
      schemaVersion: 10,
      completedDate: '2026-11-16',
      priorJuzList: [30],
      lvMaghribEnabled: pace === 20,
      lvPace: pace,
      lvManzilPage: 582,
      sabaq: { mode: 'one_page', currentPage: 1, sundayNewSabaq: true },
      sabqiHistory: []
    });
    for (let d = 0; d < 141; d += 1) {
      h.setNow(new Date('2026-11-16T21:20:00+07:00').getTime() + d * 86400000);
      const ctx = h.ctx.getLVManzilContext();
      const sl = h.ctx.getLVManzilSlice(ctx, h.getState().lvManzilPage, 0, pace);
      const expectedChunk = ctx.pool.slice((sl.passNo - 1) * pace, sl.passNo * pace);
      assert.deepStrictEqual(Array.from(sl.pages), expectedChunk);
      passManzilAndSabqiForTest(h);
      h.click('gatePassBtn');
    }
  }

  // BUG-40: Empty-pool AND non-empty-pool Daftar Manzil lists all pending partial pages
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [],
    sabaq: { mode: 'one_page', currentPage: 10 },
    sabqiHistory: [3, 4, 5, 6, 7, 8, 9].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
    conservedPartialSpans: {
      1: { page: 1, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' },
      2: { page: 2, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' }
    }
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('btnShowManzilList');
  assert.ok(h.el('hifzCorpusListBox').children[0].textContent.includes('Halaman 1'));
  assert.ok(h.el('hifzCorpusListBox').children[0].textContent.includes('Halaman 2'));

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [],
    sabaq: { mode: 'one_page', currentPage: 10 },
    sabqiHistory: [4, 5, 6, 7, 8, 9].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
    conservedPartialSpans: {
      1: { page: 1, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' },
      3: { page: 3, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' }
    }
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.click('btnShowManzilList');
  assert.ok(h.el('hifzCorpusListBox').children[0].textContent.includes('HALAMAN 2'));
  assert.ok(h.el('hifzCorpusListBox').children[0].textContent.includes('halaman 1 (Baris 1–8) & halaman 3 (Baris 1–4)'));

  // BUG-36: Multiple conservedPartialSpans retained in Phase 3 AND Phase 4
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    lvPace: 10,
    lvMaghribEnabled: false,
    lvManzilPage: 1,
    sabaq: { mode: 'one_page', currentPage: 25 },
    sabqiHistory: [18, 19, 20, 21, 22, 23, 24].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
    conservedPartialSpans: {
      5: { page: 5, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' },
      10: { page: 10, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' }
    }
  });
  const rxMulti3 = h.engine.getPrescription(3, 1, h.now());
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
    hvNextJuz: 1,
    sabaq: { mode: 'one_page', currentPage: 49 },
    sabqiHistory: [42, 43, 44, 45, 46, 47, 48].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
    conservedPartialSpans: {
      5: { page: 5, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' },
      25: { page: 25, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' }
    }
  });
  const rxMulti4 = h.engine.getPrescription(4, 1, h.now());
  assert.strictEqual(rxMulti4.steps[0].spans.length, 2);
  assert.strictEqual(rxMulti4.steps[0].spans[0].finishText, 'Hal. 5 Baris 8');
  assert.strictEqual(rxMulti4.steps[0].spans[1].startText, 'Hal. 6 Baris 1');
  assert.strictEqual(rxMulti4.maghribPart.spans.length, 2);
  assert.strictEqual(rxMulti4.maghribPart.spans[0].finishText, 'Hal. 25 Baris 4');
  assert.strictEqual(rxMulti4.maghribPart.spans[1].startText, 'Hal. 26 Baris 1');

  // BUG-37: Phase 3 Maghrib dawnTarget seamlessly merges trailing contiguous partial page
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [30],
    lvMaghribEnabled: true,
    lvPace: 20,
    lvManzilPage: 1,
    sabaq: { mode: 'one_page', currentPage: 19 },
    sabqiHistory: [12, 13, 14, 15, 16, 17, 18].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
    conservedPartialSpans: { 11: { page: 11, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' } }
  });
  const rxMag = h.engine.getPrescription(3, 1, h.now());
  assert.strictEqual(rxMag.steps[0].spans.length, 1);
  assert.strictEqual(rxMag.steps[0].finishText, 'Hal. 11 Baris 8');

  // BUG-38: Phase 4 -> Phase 3 downgrade initializes lvManzilPage immediately when null
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [],
    lvManzilPage: null,
    sabaq: { mode: 'one_page', currentPage: 150 },
    sabqiHistory: []
  });
  assert.strictEqual(h.getState().hifzPhase, 4);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqPage', '25');
  assert.strictEqual(h.getState().hifzPhase, 3);
  assert.strictEqual(h.getState().lvManzilPage, 1);
});

test('41. [REGRESI AUDIT] Kebocoran Parsial Aktif, Sinkronisasi Lintas Mode Halaman Sama, splitSingleJuz Parsial/Celah & Khatam RangeEnd', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T08:00:00+07:00' });

  // 1. Active page partial must NOT leak into Manzil when subSlot=0 / empty sabqiHistory, while targetCompleted partial IS kept
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'half_page', rangeStartPage: 25, rangeEndPage: 604, currentPage: 25, subSlot: 0 },
    sabqiHistory: [],
    conservedPartialSpans: { 25: { page: 25, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' } }
  });
  assert.deepStrictEqual(h.ctx.getAllPartialPageSpans([], h.getState().sabaq), []);
  assert.strictEqual(h.ctx.getLVManzilContext().partials.length, 0);

  const pg299Ayahs = h.ctx.getAyahsOnPage(299);
  const pg299Start = pg299Ayahs[0];
  const pg299Mid = pg299Ayahs[Math.floor(pg299Ayahs.length / 2)];
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: {
      mode: 'ayah',
      rangeStartPage: 293,
      rangeEndPage: 299,
      currentPage: 299,
      targetStartSurahNum: 18,
      targetStartAyah: 1,
      targetEndSurahNum: pg299Mid.s,
      targetEndAyah: pg299Mid.a,
      targetCompleted: true
    },
    sabqiHistory: [],
    conservedPartialSpans: { 299: { page: 299, from: pg299Start, to: pg299Mid, label: `Al-Kahf ${pg299Start.s}:${pg299Start.a}–${pg299Mid.a}` } }
  });
  assert.strictEqual(h.ctx.getAllPartialPageSpans([], h.getState().sabaq).length, 1);

  // 2. syncConservedPartialSpans handles mixed ayah <-> quarter_page on the same page
  const pg25Ayahs = h.ctx.getAyahsOnPage(25);
  const first25 = pg25Ayahs[0];
  const mid25 = pg25Ayahs[Math.min(1, pg25Ayahs.length - 1)];
  const last25 = pg25Ayahs[pg25Ayahs.length - 1];

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'quarter_page', currentPage: 25, subSlot: 3 },
    conservedPartialSpans: {}
  });
  const mixA = [
    { mode: 'ayah', approxPage: 25, segments: [{ surahNum: first25.s, startAyah: first25.a, endAyah: first25.a }] },
    { mode: 'quarter_page', approxPage: 25, startLine: 9, endLine: 12, subSlot: 2 }
  ];
  h.ctx.syncConservedPartialSpans(mixA, { approxPage: 26, isCompleted: false });
  assert.strictEqual(h.getState().conservedPartialSpans[25].label, 'Baris 1–12');
  h.ctx.syncConservedPartialSpans([...mixA, { mode: 'quarter_page', approxPage: 25, startLine: 13, endLine: 15, subSlot: 3 }], { approxPage: 26, isCompleted: false });
  assert.strictEqual(h.getState().conservedPartialSpans[25], undefined);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'ayah', surahNum: last25.s, startAyah: last25.a, currentPage: 25 },
    conservedPartialSpans: {}
  });
  const mixB = [
    { mode: 'quarter_page', approxPage: 25, startLine: 1, endLine: 4, subSlot: 0 },
    { mode: 'ayah', approxPage: 25, segments: [{ surahNum: mid25.s, startAyah: mid25.a, endAyah: mid25.a }] }
  ];
  h.ctx.syncConservedPartialSpans(mixB, { approxPage: 26, isCompleted: false });
  assert.ok(h.getState().conservedPartialSpans[25] && h.getState().conservedPartialSpans[25].to.a === mid25.a);
  h.ctx.syncConservedPartialSpans([...mixB, { mode: 'ayah', approxPage: 25, segments: [{ surahNum: last25.s, startAyah: last25.a, endAyah: last25.a }] }], { approxPage: 26, isCompleted: false });
  assert.strictEqual(h.getState().conservedPartialSpans[25], undefined);

  // 3. Phase 4 splitSingleJuz: partial-only >= 2 pages & gapped full pages + internal partial
  // (priorJuzList [2..8] only sums to 140 full pages because Juz 6 has 19 pages -> stays Phase 3; [2..9] = 160 > 141 -> Phase 4)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: true,
    hvNextJuz: 1,
    sabaq: { mode: 'one_page', currentPage: 10 },
    sabqiHistory: [3, 4, 5, 6, 7, 8, 9].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
    conservedPartialSpans: {
      1: { page: 1, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' },
      2: { page: 2, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' }
    }
  });
  assert.strictEqual(h.getState().hifzPhase, 3);
  assert.strictEqual(h.engine.getPrescription(4, 1, h.now()).hvRange, undefined);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2, 3, 4, 5, 6, 7, 8, 9],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: true,
    hvNextJuz: 1,
    sabaq: { mode: 'one_page', currentPage: 10 },
    sabqiHistory: [3, 4, 5, 6, 7, 8, 9].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
    conservedPartialSpans: {
      1: { page: 1, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' },
      2: { page: 2, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' }
    }
  });
  assert.strictEqual(h.getState().hifzPhase, 4);
  const rxPartialOnly = h.engine.getPrescription(4, 1, h.now());
  assert.strictEqual(rxPartialOnly.hvRange.dawnPart.startText, 'Hal. 1 Baris 1');
  assert.strictEqual(rxPartialOnly.hvRange.dawnPart.finishText, 'Hal. 1 Baris 8');
  assert.strictEqual(rxPartialOnly.hvRange.maghribPart.startText, 'Hal. 2 Baris 1');
  assert.strictEqual(rxPartialOnly.hvRange.maghribPart.finishText, 'Hal. 2 Baris 4');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: true,
    hvNextJuz: 1,
    sabaq: { mode: 'one_page', currentPage: 29 },
    sabqiHistory: [22, 23, 24, 25, 26, 27, 28].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
    conservedPartialSpans: { 5: { page: 5, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' } }
  });
  const rxGap = h.engine.getPrescription(4, 1, h.now());
  assert.strictEqual(rxGap.hvRange.dawnPart.label, 'Juz 1 · halaman 1–4 & 6–11 + halaman 5');
  assert.ok(rxGap.hvRange.dawnPart.ayahRange.includes('halaman 5 · Baris 1–8'));
  assert.strictEqual(rxGap.hvRange.maghribPart.label, 'Juz 1 · halaman 12–21');

  // 4. Re-submitting unchanged end boundaries preserves sabaqCompleted=true
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'one_page', currentPage: 604, sabaqCompleted: true }
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeEnd', '604');
  assert.strictEqual(h.getState().sabaq.sabaqCompleted, true);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'ayah', surahNum: 114, startAyah: 6, currentPage: 604, sabaqCompleted: true }
  });
  h.engine.syncSettingsDrawerUI();
  h.setInput('inpSabaqEndAyah', '6');
  assert.strictEqual(h.getState().sabaq.sabaqCompleted, true);

  // 5. Mode switch preserves real cross-mode sabqiHistory
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'quarter_page', currentPage: 1, subSlot: 3 },
    sabqiHistory: [
      { mode: 'quarter_page', approxPage: 1, startLine: 2, endLine: 3, subSlot: 0 },
      { mode: 'quarter_page', approxPage: 1, startLine: 4, endLine: 5, subSlot: 1 },
      { mode: 'quarter_page', approxPage: 1, startLine: 6, endLine: 7, subSlot: 2 }
    ]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('selSabaqMode', 'half_page');
  assert.strictEqual(h.getState().sabqiHistory.length, 3);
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
        sabaq: {
          mode: 'one_page',
          targetJuz: 30,
          rangeStartPage: 582,
          rangeEndPage: 604,
          currentPage: 582,
          targetStartSurahNum: 78,
          targetStartAyah: 1,
          targetEndSurahNum: 114,
          targetEndAyah: 6,
          sundayNewSabaq: true
        }
      }
    }
  });

  // 1. Selesaikan seluruh 23 halaman Juz 30
  let dayIdx = 0;
  for (let p = 582; p <= 604; p += 1) {
    h.setNow(startMs + dayIdx * 86400000);
    dayIdx += 1;
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
  }
  assert.strictEqual(h.getState().sabaq.targetCompleted, true);
  assert.strictEqual(h.getState().sabqiHistory.length, 7);
  // Sabqi belum habis -> Juz 30 belum otomatis masuk priorJuzList
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);

  // 2. Kosongkan 6 item Sabqi pertama -> masih >= 1 item -> belum masuk priorJuzList
  for (let i = 0; i < 6; i += 1) {
    h.setNow(startMs + dayIdx * 86400000);
    dayIdx += 1;
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
    assert.strictEqual(h.getState().sabqiHistory.length, 6 - i);
    assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);
  }

  // 3. Item Sabqi terakhir lulus ke Manzil -> priorJuzList & checkbox UI otomatis terbarui ke [30]!
  h.setNow(startMs + dayIdx * 86400000);
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().sabqiHistory.length, 0);
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), [30]);
  assert.strictEqual(h.el('priorJuzCheckbox_30').checked, true);
  assert.strictEqual(h.el('priorJuzDropdownText').textContent, 'Juz 30');

  // 4. Undo & re-pass lalu Reset Hari Ini tetap mengembalikan priorJuzList cleanly
  h.click('undoBtn');
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);
  assert.strictEqual(h.getState().sabqiHistory.length, 1);
  assert.strictEqual(h.el('priorJuzCheckbox_30').checked, false);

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
  assert.ok(h.ctx.getLVManzilContext().pool.includes(582) && h.ctx.getLVManzilContext().pool.includes(604));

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
    sabaq: {
      mode: 'ayah',
      targetJuz: 3,
      rangeStartPage: 42,
      rangeEndPage: 61,
      surahNum: 3,
      startAyah: 92,
      targetStartSurahNum: 2,
      targetStartAyah: 253,
      targetEndSurahNum: 3,
      targetEndAyah: 92,
      ayahsPerDay: 5,
      currentPage: 61,
      sundayNewSabaq: true
    },
    sabqiHistory: []
  });
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().sabaq.targetCompleted, true);
  assert.strictEqual(h.getState().sabqiHistory.length, 1);
  // Hari ke-1..6 di Sabqi belum lulus ke Manzil (tidak lulus prematur di hari ke-2)
  const j3StartMs = new Date('2026-11-17T21:20:00+07:00').getTime();
  for (let d = 0; d < 6; d += 1) {
    h.setNow(j3StartMs + (d * 86400000));
    passManzilAndSabqiForTest(h);
    h.click('gatePassBtn');
    assert.strictEqual(h.getState().sabqiHistory.length, 1);
    assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);
  }
  // Hari ke-7 di Sabqi lulus penuh ke Manzil -> Juz 3 otomatis masuk priorJuzList
  h.setNow(j3StartMs + (6 * 86400000));
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().sabqiHistory.length, 0);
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
        lvManzilPage: 1,
        lvMaghribEnabled: true,
        lvPace: 20,
        primarySubStep: 0,
        sabaq: { mode: 'half_page', currentPage: 23, subSlot: 1 },
        sabqiHistory: [
          { mode: 'half_page', approxPage: 22, startLine: 1, endLine: 8, subSlot: 0 },
          { mode: 'half_page', approxPage: 22, startLine: 9, endLine: 15, subSlot: 1 },
          { mode: 'half_page', approxPage: 23, startLine: 1, endLine: 8, subSlot: 0 }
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
  assert.strictEqual(h.el('quranPagePicker').value, '1');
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
  h.click('quranHeaderSearchBtn');
  h.click('quranCloseBtn');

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
  assert.strictEqual(headerChildren[2].id, 'quranPrevPageBtn');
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
  h.click('quranHeaderSearchBtn');
  h.click('quranCloseBtn');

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
  h.click('quranHeaderSearchBtn');
  h.click('quranCloseBtn');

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
        sabaq: { mode: 'quarter_page', currentPage: 23, subSlot: 0 }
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
    sabqiBound: h.ctx.extractSabqiUnitBound({ mode: 'ayah', approxPage: 23, segments: [{ surahNum: 2, startAyah: 150, endAyah: 150 }] }, true),
    modeSwitchToAyah: h.ctx.computeModeSwitchPatch(h.ctx.normalizeSabaqState({ mode: 'quarter_page', currentPage: 23, subSlot: 2 }), 'ayah'),
    modeSwitchFromAyah: h.ctx.computeModeSwitchPatch(h.ctx.normalizeSabaqState({ mode: 'ayah', surahNum: 2, startAyah: 151, currentPage: 23 }), 'quarter_page'),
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
  h.click('quranHeaderSearchBtn');
  h.click('quranCloseBtn');

  // 1. Uji semua 4 slot 1/4 halaman pada Hal. 23 (15 baris, ayat 2:150 terbelah antara baris 8 & 9)
  const quarterExpected = [
    [0, [1, 2, 3, 4], 2, 146, 2, 148],
    [1, [5, 6, 7, 8], 2, 149, 2, 150],
    [2, [9, 10, 11, 12], 2, 150, 2, 152],
    [3, [13, 14, 15], 2, 152, 2, 153]
  ];
  for (const [slot, expectedLines, _sS, sA, _fS, fA] of quarterExpected) {
    h.engine.setState({ primarySubStep: 2, sabaq: { mode: 'quarter_page', currentPage: 23, subSlot: slot } });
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
    h.click('quranHeaderSearchBtn');
    h.click('quranCloseBtn');
  }

  // 2. Uji 1/2 halaman Atas (1..8) dan Bawah (9..15) pada Hal. 23
  for (const [slot, expectedLines] of [[0, [1, 2, 3, 4, 5, 6, 7, 8]], [1, [9, 10, 11, 12, 13, 14, 15]]]) {
    h.engine.setState({ primarySubStep: 2, sabaq: { mode: 'half_page', currentPage: 23, subSlot: slot } });
    h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
    for (let i = 0; i < 4; i += 1) await Promise.resolve();
    const lines = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line');
    const activeLines = lines.filter((el) => el.classList.contains('is-current-line')).map((el) => Number(el.dataset.line));
    assert.deepStrictEqual(activeLines, expectedLines);
    h.click('quranHeaderSearchBtn');
    h.click('quranCloseBtn');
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
      h.engine.setState({ primarySubStep: 2, sabaq: { mode: 'quarter_page', currentPage: pg, subSlot: q } });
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
      h.click('quranHeaderSearchBtn');
      h.click('quranCloseBtn');
    }
    const expectedAyahLines = pg === 1 ? [2, 3, 4, 5, 6, 7, 8] : [3, 4, 5, 6, 7, 8];
    assert.deepStrictEqual(seenQuarterLines, expectedAyahLines);

    const seenHalfLines = [];
    for (let hf = 0; hf < 2; hf += 1) {
      h.engine.setState({ primarySubStep: 2, sabaq: { mode: 'half_page', currentPage: pg, subSlot: hf } });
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
      h.click('quranHeaderSearchBtn');
      h.click('quranCloseBtn');
    }
    assert.deepStrictEqual(seenHalfLines, expectedAyahLines);

    h.engine.setState({ primarySubStep: 2, sabaq: { mode: 'one_page', currentPage: pg } });
    h.engine.render();
    assert.strictEqual(h.el('subStepStartVal').textContent, `Hal. ${pg} Baris 1`);
    assert.strictEqual(h.el('subStepFinishVal').textContent, `Hal. ${pg} Baris 8`);
  }

  // Cek perpindahan mode ayah (2:4 pada baris 6 Hal. 2) -> half_page memilih Bawah (slot 1), & opsi dropdown quarter di Hal. 2
  const p2Switch = h.ctx.computeModeSwitchPatch(h.ctx.normalizeSabaqState({ mode: 'ayah', surahNum: 2, startAyah: 4, currentPage: 2 }), 'half_page');
  assert.strictEqual(p2Switch.subSlot, 1);
  h.engine.setState({ sabaq: { mode: 'quarter_page', currentPage: 2, subSlot: 0 } });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.deepStrictEqual(h.el('selSabaqQuarterSlot').options.map((o) => o.textContent), ['Baris 3–4', 'Baris 5', 'Baris 6–7', 'Baris 8']);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Pastikan pembacaan koordinat baris Hal. 1 & 2 murni dari field numerik (tanpa parser regex legacy)
  assert.strictEqual(h.ctx.parseSabqiPageLineSpan, undefined);
  assert.deepStrictEqual(
    h.ctx.getSabqiLineRange(h.ctx.createSabqiRecord({ mode: 'half_page', approxPage: 1, subSlot: 0, unitShort: 'TEKS_BEBAS' })),
    { startLine: 2, endLine: 5 }
  );
  assert.deepStrictEqual(
    h.ctx.getSabqiLineRange(h.ctx.createSabqiRecord({ mode: 'quarter_page', approxPage: 2, subSlot: 1, unitShort: 'TEKS_BEBAS' })),
    { startLine: 5, endLine: 5 }
  );

  // Progresi konservasi 15 hari quarter_page Hal. 1 -> Hal. 2 -> Hal. 3:
  // tiap seperempat Hal. 1 & 2 bertahap masuk Manzil sebagai parsial (2-3, 2-5, 2-7 -> penuh 1; 3-4, 3-5, 3-7 -> penuh 2)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [],
    sabaq: { mode: 'quarter_page', currentPage: 1, subSlot: 0, sundayNewSabaq: true },
    sabqiHistory: []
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
      const lv = h.ctx.getLVManzilContext();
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
    sabaq: { mode: 'ayah', surahNum: 2, startAyah: 150, ayahsPerDay: 1, currentPage: 23 }
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 4; i += 1) await Promise.resolve();
  const linesAy = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line');
  assert.strictEqual(linesAy[7].classList.contains('is-current-line'), true);
  assert.strictEqual(linesAy[8].classList.contains('is-current-line'), true);
  assert.strictEqual(linesAy[6].querySelectorAll('.is-current').length, 0);
  assert.strictEqual(linesAy[9].querySelectorAll('.is-current').length, 0);
  h.click('quranHeaderSearchBtn');
  h.click('quranCloseBtn');

  // 5. Uji computeModeSwitchPatch presisi via peta baris statis (quarter_page slot 2 Hal. 23 -> ayah -> quarter_page)
  const pToAy = h.ctx.computeModeSwitchPatch(h.ctx.normalizeSabaqState({ mode: 'quarter_page', currentPage: 23, subSlot: 2 }), 'ayah');
  assert.strictEqual(pToAy.surahNum, 2);
  assert.strictEqual(pToAy.startAyah, 150);
  const pToQ = h.ctx.computeModeSwitchPatch(h.ctx.normalizeSabaqState({ mode: 'ayah', surahNum: 2, startAyah: 151, currentPage: 23 }), 'quarter_page');
  assert.strictEqual(pToQ.subSlot, 2);
});

test('47. [AUDIT HIGHLIGHT] getSabqiItemCumRanges, getPartialSpanCumRanges, Urutan lineRanges, Campuran Ayah+Baris & Multi-Halaman ayahCumRanges', async () => {
  const mushafJson = buildSyntheticQuranMushafJson();
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    fetchBehavior: async (url) => {
      if (String(url).includes('quran-mushaf.json')) return { ok: true, status: 200, async text() { return mushafJson; } };
      return { ok: false, status: 404, async text() { return ''; } };
    }
  });
  h.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);

  // 1. Uji langsung getSabqiItemCumRanges lintas 5 mode termasuk lintas surah
  const qItem = h.ctx.getSabqiItemCumRanges({ mode: 'quarter_page', approxPage: 23, startLine: 5, endLine: 8, subSlot: 1 });
  assert.strictEqual(qItem.length, 1);
  assert.ok(qItem[0].startCum <= qItem[0].endCum);

  const ayCross = h.ctx.getSabqiItemCumRanges({ mode: 'ayah', approxPage: 560, segments: [{ surahNum: 65, startAyah: 10, endAyah: 12 }, { surahNum: 66, startAyah: 1, endAyah: 2 }] });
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
    lvManzilPage: 2,
    sabaq: { mode: 'one_page', currentPage: 12 },
    sabqiHistory: [5, 6, 7, 8, 9, 10, 11].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
    conservedPartialSpans: { 1: { page: 1, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' } }
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranPagePicker').value, '1');
  h.click('quranHeaderSearchBtn');
  h.click('quranCloseBtn');

  // 4. Uji campuran Sabqi (ayah Hal. 22 + half_page Hal. 23) membuka halaman paling awal (Hal. 22)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    primarySubStep: 1,
    sabaq: { mode: 'half_page', currentPage: 23, subSlot: 1 },
    sabqiHistory: [
      { mode: 'ayah', approxPage: 22, segments: [{ surahNum: 2, startAyah: 142, endAyah: 145 }] },
      { mode: 'half_page', approxPage: 23, startLine: 1, endLine: 8, subSlot: 0 }
    ]
  });
  const mixedTarget = h.ctx.getActiveQuranHifzTarget(h.now());
  assert.strictEqual(mixedTarget.targetPage, 22);
  assert.strictEqual(mixedTarget.firstRef.s, 2);
  assert.strictEqual(mixedTarget.firstRef.a, 142);

  // 5. Uji multi-halaman ayahCumRanges (Hal. 22 & Hal. 23) tetap menyalakan .is-selected pada quranTargetPicker di kedua halaman
  h.engine.setState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    primarySubStep: 2,
    sabaq: { mode: 'ayah', surahNum: 2, startAyah: 143, ayahsPerDay: 8, currentPage: 22 }
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranPagePicker').value, '22');
  assert.strictEqual(h.el('quranTargetPicker')._cselectTrigger.classList.contains('is-selected'), true);
  h.click('quranNextPageBtn');
  assert.strictEqual(h.el('quranPagePicker').value, '23');
  assert.strictEqual(h.el('quranTargetPicker')._cselectTrigger.classList.contains('is-selected'), true);
  assert.deepStrictEqual(hlSorted, {
    lineRanges: [
      { page: 1, startLine: 1, endLine: 4 },
      { page: 2, startLine: 1, endLine: 15 },
      { page: 3, startLine: 1, endLine: 15 }
    ],
    ayahCumRanges: []
  });
  assert.deepStrictEqual(h.ctx.getSabaqHighlight(h.getState().sabaq), {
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
  assert.strictEqual(htmlSource.includes('id="quranActiveTargetBtn"'), false);
  assert.strictEqual(htmlSource.includes('A−'), false);
  assert.strictEqual(htmlSource.includes('A+'), false);

  // 2. Buka reader & verifikasi header menampilkan halaman, Surah:Ayah, sisi Kanan/Kiri, dan Aktif: Manzil
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.match(h.el('quranHeaderPrimary').textContent, /^Hal\. \d+ · .+ \d+:\d+$/);
  assert.strictEqual(h.el('quranLocationStatus').textContent, 'Juz 1 · Kanan · Aktif: Manzil');
  assert.strictEqual(h.el('quranReaderScroll').classList.contains('is-zoomed'), false);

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
    hvNextJuz: 1,
    sabaq: { mode: 'one_page', currentPage: 25 },
    sabqiHistory: [
      { mode: 'one_page', unitShort: 'Halaman 5', approxPage: 5, sabqiDays: 3 },
      { mode: 'half_page', approxPage: 12, startLine: 1, endLine: 8, subSlot: 0, sabqiDays: 2 },
      { mode: 'ayah', approxPage: 22, segments: [{ surahNum: 2, startAyah: 142, endAyah: 145 }], sabqiDays: 1 }
    ]
  });
  hr.ctx.saveState(hr.getState());
  hr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(hr.el('quranPagePicker').value, '1');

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
  assert.strictEqual(hr.el('quranPagePicker').value, '12');

  // Buka non-target lagi lalu reload penuh -> saat membuka Al-Qur'an tetap langsung menampilkan Hal. 12
  hr.click('quranHeaderSearchBtn');
  hr.pickCustomSelect('quranPagePicker', '500');
  assert.strictEqual(JSON.parse(hr.storageMap.get('rutinitas_quran_reader_v1')).lastTargetPage, 12);
  hr = hr.reload();
  hr.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);
  hr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(hr.el('quranPagePicker').value, '12');
  hr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Pindah ke Langkah 2 (Sabqi dengan 3 rentang berbeda) -> target berubah -> otomatis buka rentang ke-1 (Hal. 5),
  // pilih rentang ke-2 (Hal. 12) lewat dropdown quranTargetPicker, lalu jelajah ke Hal. 500 (non-target) ->
  // keluar & buka lagi tetap menampilkan target terakhir dilihat (Hal. 12)
  hr.engine.setState({ primarySubStep: 1 });
  hr.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(hr.el('quranPagePicker').value, '5');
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
  assert.strictEqual(hr.el('quranPagePicker').value, '12');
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

  // 4. BUG-PROG-1: Juz switch warning modal when Sabqi queue is non-empty
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'one_page', targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, currentPage: 604, targetCompleted: true },
    sabqiHistory: [598, 599, 600, 601, 602, 603, 604].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' }))
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('selSabaqTargetJuz', '29');
  assert.strictEqual(h.el('confirmJuzSwitchOverlay').classList.contains('hidden'), false);
  h.click('confirmJuzSwitchCancelBtn');
  assert.strictEqual(h.el('confirmJuzSwitchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.getState().sabaq.targetJuz, 30);
  assert.strictEqual(h.getState().sabqiHistory.length, 7);

  h.setInput('selSabaqTargetJuz', '29');
  h.click('confirmJuzSwitchOkBtn');
  assert.strictEqual(h.getState().sabaq.targetJuz, 29);
  assert.strictEqual(h.getState().sabqiHistory.length, 0);

  // 5. BUG-PROG-2: Out-of-order older page in sabqiHistory does not hide graduated pages 26..33 or drop partial 25 Atas
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'one_page', currentPage: 40 },
    sabqiHistory: [
      ...[34, 35, 36, 37, 38, 39].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
      { mode: 'half_page', approxPage: 25, startLine: 9, endLine: 15, subSlot: 1 }
    ],
    conservedPartialSpans: { 25: { page: 25, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' } }
  });
  const lvOut = h.ctx.getLVManzilContext();
  assert.ok(lvOut.pool.includes(24) && !lvOut.pool.includes(25) && lvOut.pool.includes(26) && lvOut.pool.includes(33));
  assert.ok(lvOut.partials.some((ps) => ps.page === 25 && ps.label === 'Baris 1–8'));

  // 6. BUG-JUZ-END-1/2: Juz 3 unchanged end preserves rangeEndPage=61 & finishing 3:92 leaves no orphan page 62
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: {
      mode: 'ayah', targetJuz: 3, rangeStartPage: 42, rangeEndPage: 61,
      surahNum: 3, startAyah: 90, targetStartSurahNum: 2, targetStartAyah: 253,
      targetEndSurahNum: 3, targetEndAyah: 92, ayahsPerDay: 3, currentPage: 61, sundayNewSabaq: true
    }
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqEndAyah', '92');
  assert.strictEqual(h.getState().sabaq.rangeEndPage, 61);
  assert.strictEqual(h.getState().sabaq.targetJuz, 3);
  h.setNow('2026-11-16T21:20:00+07:00');
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().sabaq.targetCompleted, true);
  assert.strictEqual(h.getState().conservedPartialSpans[62], undefined);

  // 7. BUG-P3-LEAD-PARTIAL & BUG-P4-MULTI-PARTIAL
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    lvPace: 10,
    lvMaghribEnabled: false,
    lvManzilPage: 2,
    sabaq: { mode: 'one_page', currentPage: 12 },
    sabqiHistory: [5, 6, 7, 8, 9, 10, 11].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
    conservedPartialSpans: { 1: { page: 1, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' } }
  });
  const rxP3Lead = h.engine.getPrescription(3, 1, h.now());  assert.strictEqual(rxP3Lead.steps[0].startText, 'Hal. 1 Baris 1');

  // [FIX-TEST49] Exclude Juz 8 from priorJuzList because page 146 belongs to Juz 8 (pages 142-161); [2..7,9] keeps >141 pages for Phase 4
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2, 3, 4, 5, 6, 7, 9],
    hvNextJuz: 1,
    sabaq: { mode: 'one_page', currentPage: 153 },
    sabqiHistory: [
      ...[147, 148, 149, 150, 151, 152].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' }))
    ],
    conservedPartialSpans: {
      5: { page: 5, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' },
      146: { page: 146, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' }
    }
  });
  const hvcMulti = h.ctx.getHVContext();
  const hvRosterMulti = h.ctx.getHighVolumeMemorizedJuzList(
    hvcMulti.grad, hvcMulti.partial, hvcMulti.priorList, hvcMulti.targetRange, hvcMulti.conservedMap, hvcMulti.sabqiPages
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
  assert.strictEqual(h.el('windowSubtimerBox').classList.contains('hidden'), true);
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
  h.click('quranHeaderSearchBtn');
  h.click('quranCloseBtn');

  // 5. Memulai & menyelesaikan Bacaan Subuh memajukan sabaq; Undo & Reset mengembalikannya dengan bersih
  h.click('primaryActionBtn');
  assert.strictEqual(h.engine.getSelection(h.now()).timerRunning, true);
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().sabaq.currentPage, 1);
  assert.strictEqual(h.getState().sabaq.subSlot, 1);
  assert.ok(h.getState().completedBlocksToday.includes('primary_hifz'));
  h.click('undoBtn');
  assert.strictEqual(h.getState().sabaq.subSlot, 0);
  assert.strictEqual(h.getState().completedBlocksToday.includes('primary_hifz'), false);

  h.click('primaryActionBtn');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().sabaq.subSlot, 1);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'system');
  h.click('resetTodayBtn');
  assert.strictEqual(h.getState().sabaq.subSlot, 0);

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
  assert.strictEqual(exportedJson.hifzProgress.hifzEnabled, true);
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
  h.el('quranJumpInput').value = 'h23';
  h.click('quranJumpBtn');
  assert.ok(h.el('quranLocationStatus').textContent.includes(' · Kanan · '));

  h.click('quranHeaderSearchBtn');
  h.pickCustomSelect('quranPagePicker', '604');
  assert.strictEqual(h.el('quranLocationStatus').textContent, 'Juz 30 · Kiri · Aktif: Target Bacaan');

  h.click('quranPrevPageBtn');
  assert.strictEqual(h.el('quranLocationStatus').textContent, 'Juz 30 · Kanan · Aktif: Target Bacaan');
});

test('52. [REGRESI BUG PROGRESI] Sabqi Lintas Mode (BUG-SABQI-SWITCH), Wrap Hari Evaluasi (BUG-GATE-CYCLE-WRAP) & Lompat Mundur Parsial (BUG-CONSERVED-JUMP)', () => {
  // 1. BUG-SABQI-SWITCH: quarter_page slot 1 -> half_page slot 0 & ayah -> one_page tidak menghapus Sabqi di halaman yang sama
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T21:20:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        hifzEnabled: true,
        sabaq: { mode: 'quarter_page', currentPage: 23, subSlot: 0, sundayNewSabaq: true },
        sabqiHistory: []
      }
    }
  });
  passManzilAndSabqiForTest(h);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().sabaq.subSlot, 1);
  assert.strictEqual(h.getState().sabqiHistory.length, 1);

  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('selSabaqMode', 'half_page');
  assert.strictEqual(h.getState().sabaq.subSlot, 0);
  assert.strictEqual(h.getState().sabqiHistory.length, 1);
  assert.ok(h.getState().sabqiHistory[0].unitShort.includes('Baris 1–4'));

  h.setInput('selSabaqMode', 'one_page');
  assert.strictEqual(h.getState().sabqiHistory.length, 1);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'ayah', surahNum: 2, startAyah: 150, currentPage: 23 },
    sabqiHistory: [{ mode: 'ayah', approxPage: 23, segments: [{ surahNum: 2, startAyah: 146, endAyah: 149 }] }]
  });
  h.setInput('selSabaqMode', 'one_page');
  assert.strictEqual(h.getState().sabqiHistory.length, 1);

  // 2. BUG-GATE-CYCLE-WRAP: tombol gerbang khusus Sabaq ('SABAQ SELESAI' / 'ULANGI SABAQ BESOK')
  // serta wrap siklus Manzil maxDays=1, maxDays=2 (Juz 2: 20 hal), dan maxDays=3 (Juz 1: 21 hal) saat SABAQ SELESAI
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [],
    sabaq: { mode: 'one_page', currentPage: 1 }
  });
  h.setNow('2026-11-16T21:20:00+07:00');
  assert.strictEqual(h.el('gatePassBtn').textContent, 'SABAQ SELESAI');
  assert.strictEqual(h.el('gateFailBtn').textContent, 'ULANGI SABAQ BESOK');

  // Pool Manzil 1 halaman (maxDays=1) -> setelah SABAQ SELESAI tetap berada di Hari 1
  h.engine.setState({
    priorJuzList: [],
    lvManzilPage: 1,
    sabaq: { mode: 'one_page', rangeStartPage: 1, rangeEndPage: 8, currentPage: 8, sundayNewSabaq: true },
    sabqiHistory: [2, 3, 4, 5, 6, 7].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' }))
  });
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().lvManzilPage, 1);
  assert.strictEqual(h.engine.getPrescription(3, h.getState().phaseDay, h.now()).displayDay, 1);

  // Juz 2 memiliki 20 halaman (hal. 22-41, maxDays=2): hal. 32 adalah Hari 2/2 -> membungkus ke Hari 1 (hal. 22)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2],
    lvManzilPage: 32,
    sabaq: { mode: 'one_page', currentPage: 1, sundayNewSabaq: true },
    sabqiHistory: []
  });
  h.setNow('2026-11-16T21:20:00+07:00');
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().lvManzilPage, 22);
  assert.strictEqual(h.engine.getPrescription(3, h.getState().phaseDay, h.now()).displayDay, 1);

  // Juz 1 memiliki 21 halaman (hal. 1-21, maxDays=3): hal. 11 (Hari 2/3) -> hal. 21 (Hari 3/3) -> wrap hal. 1 (Hari 1/3)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1],
    lvManzilPage: 11,
    sabaq: { mode: 'one_page', currentPage: 22, sundayNewSabaq: true },
    sabqiHistory: []
  });
  h.setNow('2026-11-16T21:20:00+07:00');
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().lvManzilPage, 21);
  assert.strictEqual(h.engine.getPrescription(3, h.getState().phaseDay, h.now()).displayDay, 3);
  h.setNow('2026-11-17T21:20:00+07:00');
  passManzilAndSabqiForTest(h, true);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().lvManzilPage, 1);
  assert.strictEqual(h.engine.getPrescription(3, h.getState().phaseDay, h.now()).displayDay, 1);

  // 3. BUG-CONSERVED-JUMP: lompat mundur manual ke hal. 9 (backfill Sabqi 2..8) mempertahankan hal. 1
  // yang memang di bawah antrean Sabqi, serta membersihkan ghost conservedPartialSpans >= 9
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'one_page', currentPage: 15 },
    conservedPartialSpans: {
      1: { page: 1, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' },
      9: { page: 9, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' },
      12: { page: 12, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' }
    }
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqPage', '9');
  assert.ok(h.getState().conservedPartialSpans[1]);
  assert.strictEqual(h.getState().conservedPartialSpans[9], undefined);
  assert.strictEqual(h.getState().conservedPartialSpans[12], undefined);
});

test('53. [PROGRESI MODE BACAAN MULTI-HARI] 5 Mode Target Bacaan, Minggu Tetap Baca, & Rollover Tanpa Peringatan Evaluasi', () => {
  const h = createAppHarness({ fixedNowIso: '2026-11-22T05:10:00+07:00' }); // Minggu
  assert.strictEqual(h.getState().hifzEnabled, false);

  // Hari Minggu tetap menampilkan Bacaan Al-Quran Subuh (bukan Audit Pekanan)
  const sunSel = h.engine.getSelection(h.now());
  assert.strictEqual(sunSel.block.title, 'Bacaan Al-Quran Subuh');
  h.click('primaryActionBtn');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().sabaq.subSlot, 1);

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
  assert.strictEqual(h.getState().sabaq.targetCompleted, true);
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), []);
});

test('54. [DAWN 2-TOMBOL & GATE SABAQ STRICT] Pilihan MANZIL/SABQI Fajar, Alasan Stop di Gerbang, Auto-Rollover, SABAQ SELESAI/ULANGI, Parsial & Fase 4', () => {
  const seedSabqi = [3, 4, 5, 6, 7, 8, 9].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' }));
  const h = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 1,
        priorJuzList: [2],
        lvManzilPage: 1,
        sabaq: { mode: 'one_page', currentPage: 10, sundayNewSabaq: true },
        sabqiHistory: seedSabqi
      }
    }
  });

  // 1. Sebelum timer mulai hanya primaryActionBtn tampil; setelah timer jalan muncul tepat 2 tombol: MANZIL SELESAI & ULANGI MANZIL BESOK
  assert.strictEqual(h.el('dawnStepChoiceGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), false);
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('dawnStepChoiceGroup').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'MANZIL SELESAI');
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

  // Mulai timer Langkah 2 -> tampil tepat 2 tombol: SABQI SELESAI & ULANGI SABQI BESOK
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnStepChoiceGroup').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SABQI SELESAI');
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
  assert.strictEqual(h.getState().sabaq.currentPage, 10);
  assert.strictEqual(h.getState().lvManzilPage, 1);
  assert.strictEqual(h.getState().phaseDay, 1);
  assert.strictEqual(h.getState().sabqiHistory.length, 6);
  assert.strictEqual(h.getState().sabaqFrozen, false);

  // 3. Hari 2 (2026-11-17): Manzil selesai (2 span: Hal. 1–3 & Hal. 22–28 -> ketuk > sebelum MANZIL SELESAI),
  // Sabqi gagal -> langsung tidur tanpa mengetuk gerbang 21:15 -> rollover auto-finalisasi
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
  assert.strictEqual(h.getState().lvManzilPage, 29);
  assert.strictEqual(h.getState().phaseDay, 2);
  assert.strictEqual(h.getState().sabqiHistory.length, 6);
  assert.strictEqual(h.getState().sabqiFailedToday, false);
  assert.strictEqual(h.getState().sabaqFrozen, false);

  // 4. Hari 3 (2026-11-18): Gagal ganda (Manzil & Sabqi) -> Manzil & Sabqi keduanya tidak bergeser
  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  h.setNow('2026-11-18T21:20:00+07:00');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil dan Sabqi diulang besok.');
  assert.strictEqual(h.el('blockProtocol').textContent, '');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().lvManzilPage, 29);
  assert.strictEqual(h.getState().phaseDay, 2);
  assert.strictEqual(h.getState().sabqiHistory.length, 6);
  assert.strictEqual(h.getState().sabaq.currentPage, 10);

  // 5. Hari 4 (2026-11-19): Stop dari Pengaturan bertahan lintas hari, gerbang menampilkan alasan Pengaturan, & Sabqi tetap bergraduasi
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
  assert.strictEqual(h.getState().sabqiHistory.length, 5);
  assert.strictEqual(h.getState().lvManzilPage, 38);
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
  // pada sabqiHistory [5..9] yang berumur [6, 5, 4, 3, 2], ULANGI SABAQ BESOK menggraduasi item ke-7 (Hal. 5 -> sabqiDays 7)
  // namun item yang belum genap 7 hari tetap di Sabqi, serta memajukan Manzil ke hari berikutnya
  h.setNow('2026-11-20T21:20:00+07:00');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), false);
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('gatePassBtn').textContent, 'SABAQ SELESAI');
  assert.strictEqual(h.el('gateFailBtn').textContent, 'ULANGI SABAQ BESOK');
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 10 Baris 1');
  assert.strictEqual(h.el('rxFinishVal').textContent, 'Hal. 10 Baris 15');

  h.click('gateFailBtn');
  assert.strictEqual(h.getState().sabaq.currentPage, 10);
  assert.strictEqual(h.getState().sabqiHistory.length, 4);
  assert.strictEqual(h.getState().sabqiHistory[0].approxPage, 6);
  assert.strictEqual(h.getState().sabqiHistory[0].sabqiDays, 6);
  assert.strictEqual(h.getState().lvManzilPage, 1);
  assert.strictEqual(h.getState().gateResultToday, 'failed');

  h.click('undoBtn');
  assert.strictEqual(h.getState().lvManzilPage, 38);
  assert.strictEqual(h.getState().sabqiHistory.length, 5);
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
  assert.strictEqual(h.getState().sabaq.currentPage, 10);
  assert.strictEqual(h.getState().sabaqFrozen, false);

  // Item Sabqi hari ke-2 (sabqiDays: 0) TIDAK boleh lulus prematur saat ULANGI SABAQ BESOK
  h.setNow('2026-11-21T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-21',
    sabqiDawnPassedToday: true,
    sabaq: { mode: 'one_page', currentPage: 2 },
    sabqiHistory: [{ unitShort: 'Halaman 1', approxPage: 1, mode: 'one_page', sabqiDays: 0 }]
  });
  h.click('gateFailBtn');
  assert.strictEqual(h.getState().sabqiHistory.length, 1);
  assert.strictEqual(h.getState().sabqiHistory[0].sabqiDays, 1);
  assert.strictEqual(h.getState().sabaq.currentPage, 2);

  // 7. Pengaman hari ke-1 (Manzil kosong & Sabqi kosong menyembunyikan tombol ulang agar tidak deadlock)
  h.setNow('2026-11-22T05:10:00+07:00');
  h.engine.resetState({ schemaVersion: 10, completedDate: '2026-11-22', sabaq: { mode: 'one_page', currentPage: 1 } });
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'MANZIL SELESAI');
  assert.strictEqual(h.el('dawnStepRepeatBtn').classList.contains('hidden'), true);
  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SABQI SELESAI');
  assert.strictEqual(h.el('dawnStepRepeatBtn').classList.contains('hidden'), true);

  // 8. Konservasi parsial saat Manzil gagal di fajar & Fase 4 (>7 Juz) auto-graduasi Target Juz (setNow sebelum resetState)
  h.setNow('2026-11-23T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-23',
    phaseDay: 1,
    priorJuzList: [],
    lvManzilPage: 1,
    sabaq: { mode: 'half_page', currentPage: 10, subSlot: 1 },
    sabqiHistory: [{ mode: 'half_page', approxPage: 10, startLine: 1, endLine: 8, subSlot: 0, sabqiDays: 6 }],
    manzilFailedToday: true,
    sabqiDawnPassedToday: true,
    sabaqFrozen: true
  });
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().sabqiHistory.length, 0);
  assert.strictEqual(h.getState().conservedPartialSpans[10].label, 'Baris 1–8');
  assert.strictEqual(h.getState().lvManzilPage, 1);

  h.setNow('2026-11-24T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-24',
    phaseDay: 3,
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    hvNextJuz: 3,
    sabaq: { mode: 'one_page', targetJuz: 9, rangeStartPage: 162, rangeEndPage: 181, currentPage: 181, targetCompleted: true },
    sabqiHistory: [{ unitShort: 'Halaman 181', approxPage: 181, mode: 'one_page', sabqiDays: 6 }],
    manzilFailedToday: true,
    sabqiDawnPassedToday: true,
    sabaqFrozen: true
  });
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().hvNextJuz, 3);
  assert.strictEqual(h.getState().phaseDay, 3);
  assert.strictEqual(h.getState().sabqiHistory.length, 0);
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), [1, 2, 3, 4, 5, 6, 7, 8, 9]);

  // 9. Manzil terpecah Subuh + Maghrib: blok Maghrib menampilkan MANZIL SELESAI / ULANGI MANZIL BESOK;
  // gagal di Maghrib saja menghentikan Sabaq & menahan kursor Manzil; gagal di Subuh tetap menahan Manzil meski Maghrib lancar
  h.setNow('2026-11-25T05:10:00+07:00');
  // [FIX-TEST54-STEP9] Kosongkan customRoutines agar DEFAULT_CUSTOM_ROUTINES (daily_dzuhur_hifz, shift + startGated)
  // yang belum diselesaikan di siang hari tidak bergeser ke 18:35 dan menggeser lv_maghrib_manzil.
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-25',
    phaseDay: 1,
    priorJuzList: [2],
    lvMaghribEnabled: true,
    lvPace: 20,
    lvManzilPage: 22,
    sabaq: { mode: 'one_page', currentPage: 42 },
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
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'MANZIL SELESAI');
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
  // [FIX-TEST54-SEC9] Pada 2026-11-25 sabqiHistory kosong ([]), sehingga teks gerbang adalah 'Manzil diulang besok.' (tanpa 'sedangkan Sabqi maju').
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil diulang besok.');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().lvManzilPage, 22);
  assert.strictEqual(h.getState().sabaq.currentPage, 42);

  // Besok (2026-11-26): lulus Subuh & lulus Maghrib -> gerbang mengizinkan SABAQ SELESAI & memajukan Manzil (lvManzilPage 1 -> 21)
  h.setNow('2026-11-26T05:10:00+07:00');
  h.engine.setState({ priorJuzList: [1, 2], lvManzilPage: 1 });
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
  assert.strictEqual(h.getState().lvManzilPage, 21);
  assert.strictEqual(h.getState().sabaq.currentPage, 43);

  // Subuh gagal -> Maghrib lulus -> manzilFailedToday tetap true (harus lulus di KEDUA blok)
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

  // 10. Aturan wajib MANZIL SELESAI (saat sesi Subuh atau Maghrib dilewati sama sekali sebelum 21:15):
  // (a) Melewatkan Subuh sama sekali -> gerbang memblokir evaluasi Sabaq, menahan Manzil, dan tidak menua Sabqi
  h.setNow('2026-11-28T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-28',
    phaseDay: 1,
    priorJuzList: [2],
    lvMaghribEnabled: false,
    lvManzilPage: 22,
    sabaq: { mode: 'one_page', currentPage: 43 },
    sabqiHistory: [{ unitShort: 'Halaman 42', approxPage: 42, mode: 'one_page', sabqiDays: 6 }]
  });
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil dan Sabqi diulang besok.');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'TANDAI SELESAI');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().lvManzilPage, 22);
  assert.strictEqual(h.getState().sabaq.currentPage, 43);
  assert.strictEqual(h.getState().sabqiHistory.length, 1);
  assert.strictEqual(h.getState().sabqiHistory[0].sabqiDays, 6);

  // (b) Lulus Subuh (MANZIL SELESAI + SABQI SELESAI + Sabaq), tetapi melewatkan blok Manzil Maghrib ->
  // gerbang 21:15 tetap memblokir Sabaq, menahan Manzil untuk diulang besok, namun Sabqi tetap menua/graduasi
  h.setNow('2026-11-29T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-29',
    phaseDay: 1,
    priorJuzList: [2],
    lvMaghribEnabled: true,
    lvPace: 20,
    lvManzilPage: 22,
    sabaq: { mode: 'one_page', currentPage: 43, sundayNewSabaq: true },
    sabqiHistory: [{ unitShort: 'Halaman 42', approxPage: 42, mode: 'one_page', sabqiDays: 6 }]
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
  assert.strictEqual(h.getState().lvManzilPage, 22);
  assert.strictEqual(h.getState().sabaq.currentPage, 43);
  assert.strictEqual(h.getState().sabqiHistory.length, 0);



  // 11. Audit ketepatan label Option A, Dzuhur, #freezeBanner, targetCompleted tanpa Manzil, & Audit Minggu Hari ke-1
  // [FIX-TEST54-DZUHUR-COMPLETED] Tandai 'primary_hifz' selesai pada simulasi 12:20 agar getCurrentOrNextBlock memilih
  // blok Dzuhur (daily_dzuhur_hifz) dan tidak menggeser Subuh ke 12:20 dengan teks #hifzPrescriptionText usang.
  h.setNow('2026-11-30T12:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-30',
    completedBlocksToday: ['primary_hifz'],
    priorJuzList: [2],
    lvManzilPage: 22,
    manzilFailedToday: true,
    sabqiDawnPassedToday: true,
    sabaqFrozen: true,
    gateResultToday: 'failed_prev',
    sabaq: { mode: 'one_page', currentPage: 10 },
    sabqiHistory: [{ unitShort: 'Halaman 9', approxPage: 9, mode: 'one_page', sabqiDays: 0 }]
  });
  // Sabqi lulus tetapi Manzil gagal -> Dzuhur menampilkan MULAI/SELESAI Manzil aktual, & #freezeBanner memprioritaskan stop hari ini di atas failed_prev
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'daily_dzuhur_hifz');
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'ULANGI MANZIL');
  assert.strictEqual(h.el('rxStartFinish').classList.contains('hidden'), false);
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 22 Baris 1');
  assert.strictEqual(h.el('rxFinishVal').textContent, 'Hal. 31 Baris 15');
  assert.strictEqual(h.el('freezeReasonText').textContent, 'MANZIL DIULANG BESOK');
  assert.strictEqual(h.el('freezeDayText').textContent, 'SABAQ DIHENTIKAN');

  // manualFrozen + Manzil gagal di gerbang 21:15 tetap mempertahankan pengingat Pengaturan
  h.setNow('2026-11-30T21:20:00+07:00');
  h.engine.setState({ sabaqManualFrozen: true, sabaqFrozenForNextDay: true });
  h.engine.render();
  assert.ok(h.el('hifzPrescriptionText').textContent.includes('Manzil diulang besok, sedangkan Sabqi maju.'));
  assert.ok(h.el('hifzPrescriptionText').textContent.includes('Aktifkan kembali hafalan baru di Pengaturan saat siap lanjut.'));

  // Hari 1 manual stop tanpa Manzil & Sabqi -> (tanpa "Belum ada" atau "Sabqi")
  h.setNow('2026-12-01T12:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    completedBlocksToday: ['primary_hifz'],
    priorJuzList: [],
    sabaqManualFrozen: true,
    sabaqFrozen: true,
    sabaqFrozenForNextDay: true,
    sabaq: { mode: 'one_page', currentPage: 1 }
  });
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'daily_dzuhur_hifz');
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Sabaq Dihentikan');

  // Matriks lengkap formatFrozenTargetShort x formatReadingTargetForDisplay x Dzuhur UI & pratinjau besok
  // (2 hasManzil x 3 jumlah Sabqi [0,1,7] x 7 kombinasi fail/manual aktif + 24 pratinjau = 66 skenario)
  let frozenMatrixChecks = 0;
  for (const hasManzil of [false, true]) {
    for (const sabqiCnt of [0, 1, 7]) {
      const hist = Array.from({ length: sabqiCnt }, (_, idx) => ({
        unitShort: `Halaman ${idx + 1}`,
        approxPage: idx + 1,
        mode: 'one_page',
        sabqiDays: (sabqiCnt - 1) - idx
      }));
      const sabaqSeed = { mode: 'one_page', currentPage: sabqiCnt + 1, sundayNewSabaq: true };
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
              lvManzilPage: hasManzil ? 582 : null,
              manzilFailedToday: mFail,
              sabqiFailedToday: sFail,
              sabqiDawnPassedToday: !sFail && sabqiCnt > 0,
              sabaqManualFrozen: manualStop,
              sabaqFrozenExternal: manualStop,
              sabaqFrozenForNextDay: manualStop,
              sabaqFrozen: true,
              sabaq: sabaqSeed,
              sabqiHistory: hist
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

  // Target selesai (Hal. 1-5) sebelum ada Manzil (seluruh Hal. 1–5 masih di Sabqi, 0 halaman lulus Manzil) -> gerbang 21:15 memajukan Sabqi saja;
  // jika Hal. 1–4 sudah lulus ke Manzil dan Manzil lulus di Subuh, gerbang menyebut Manzil dan Sabqi.
  h.setNow('2026-12-01T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    manzilDawnPassedToday: false,
    sabqiDawnPassedToday: true,
    sabaq: { mode: 'one_page', rangeStartPage: 1, rangeEndPage: 5, currentPage: 5, targetCompleted: true },
    sabqiHistory: [1, 2, 3, 4, 5].map((p, idx) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 4 - idx }))
  });
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Tidak ada hafalan baru. Menutup hari ini, memajukan Sabqi.');

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    manzilDawnPassedToday: true,
    sabqiDawnPassedToday: true,
    sabaq: { mode: 'one_page', rangeStartPage: 1, rangeEndPage: 5, currentPage: 5, targetCompleted: true },
    sabqiHistory: [{ unitShort: 'Halaman 5', approxPage: 5, mode: 'one_page', sabqiDays: 0 }]
  });
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Tidak ada hafalan baru. Menutup hari ini, memajukan Manzil dan Sabqi.');

  // Audit Minggu Hari ke-1 tanpa Manzil & Sabqi -> #blockProtocol tidak boleh mengklaim "Manzil maju."
  h.setNow('2026-12-06T21:20:00+07:00'); // Minggu
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-06',
    priorJuzList: [],
    sabaq: { mode: 'one_page', currentPage: 1, sundayNewSabaq: false },
    sabqiHistory: []
  });
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'EVALUASI PEKANAN MINGGU');
  assert.strictEqual(h.el('blockProtocol').textContent, 'Belum ada antrean Sabqi atau Manzil.');

  // 12. Manzil Lulus / Gagal di Fajar lalu Sabqi dibiarkan tak tersentuh sampai evaluasi pukul 21:40:
  // (a) Manzil LULUS + Sabqi tak tersentuh (memiliki 1 item Sabqi) -> gerbang 21:40 WAJIB memblokir evaluasi Sabaq,
  //     menampilkan 'Manzil maju, sedangkan Sabqi diulang besok.', memajukan Manzil, dan menahan Sabqi agar tidak lulus.
  //     [FIX-TEST54-SEC12] Tetapkan rangeStartPage: 42, rangeEndPage: 61 agar Hal. 1–21 tidak ikut terhitung lulus di luar priorJuzList: [2].
  h.setNow('2026-12-07T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-07',
    phaseDay: 1,
    priorJuzList: [2],
    lvMaghribEnabled: false,
    lvManzilPage: 22,
    sabaq: { mode: 'one_page', rangeStartPage: 42, rangeEndPage: 61, currentPage: 43, sundayNewSabaq: true },
    sabqiHistory: [{ unitShort: 'Halaman 42', approxPage: 42, mode: 'one_page', sabqiDays: 6 }],
    customRoutines: []
  });
  h.click('primaryActionBtn');
  h.click('dawnStepPassBtn');
  // Sabqi di Langkah 1 dibiarkan tak tersentuh hingga 21:40
  h.setNow('2026-12-07T21:40:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'presleep_gate');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil maju, sedangkan Sabqi diulang besok.');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'TANDAI SELESAI');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().lvManzilPage, 32);
  assert.strictEqual(h.getState().phaseDay, 2);
  assert.strictEqual(h.getState().sabqiHistory.length, 1);
  assert.strictEqual(h.getState().sabqiHistory[0].sabqiDays, 6);
  assert.strictEqual(h.getState().sabaq.currentPage, 43);
  // Setelah TANDAI SELESAI pada 21:40 barulah beralih ke pratinjau besok
  assert.strictEqual(h.engine.getSelection(h.now()).status, 'TOMORROW');

  // (b) Manzil GAGAL + Sabqi tak tersentuh (memiliki 1 item Sabqi) -> gerbang 21:40 menampilkan template
  //     'Manzil dan Sabqi diulang besok.' dan menahan keduanya (Manzil & Sabqi tidak bergeser/menua)
  h.setNow('2026-12-08T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-08',
    phaseDay: 1,
    priorJuzList: [2],
    lvMaghribEnabled: false,
    lvManzilPage: 22,
    sabaq: { mode: 'one_page', rangeStartPage: 42, rangeEndPage: 61, currentPage: 43, sundayNewSabaq: true },
    sabqiHistory: [{ unitShort: 'Halaman 42', approxPage: 42, mode: 'one_page', sabqiDays: 6 }],
    customRoutines: []
  });
  h.click('primaryActionBtn');
  h.click('dawnStepRepeatBtn');
  h.setNow('2026-12-08T21:40:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'presleep_gate');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil dan Sabqi diulang besok.');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().lvManzilPage, 22);
  assert.strictEqual(h.getState().phaseDay, 1);
  assert.strictEqual(h.getState().sabqiHistory.length, 1);
  assert.strictEqual(h.getState().sabqiHistory[0].sabqiDays, 6);
  assert.strictEqual(h.getState().sabaq.currentPage, 43);

  // (c) Tidak ada Manzil (Hari 1-7, currentPage: 2 dengan Hal. 1 masih di Sabqi -> 0 halaman lulus) + Sabqi tak tersentuh ->
  //     gerbang 21:40 menampilkan 'Sabqi diulang besok.' tanpa menyebut Manzil
  h.setNow('2026-12-09T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-09',
    phaseDay: 1,
    priorJuzList: [],
    sabaq: { mode: 'one_page', currentPage: 2 },
    sabqiHistory: [{ unitShort: 'Halaman 1', approxPage: 1, mode: 'one_page', sabqiDays: 6 }],
    customRoutines: []
  });
  h.setNow('2026-12-09T21:40:00+07:00');
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Sabqi diulang besok.');
  h.click('primaryActionBtn');
  assert.strictEqual(h.getState().sabqiHistory.length, 1);
  assert.strictEqual(h.getState().sabqiHistory[0].sabqiDays, 6);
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
        lvManzilPage: 1,
        completedBlocksToday: ['primary_hifz'],
        sabaq: { mode: 'half_page', currentPage: 25, subSlot: 0, sundayNewSabaq: true },
        sabqiHistory: [{ unitShort: 'Halaman 24', approxPage: 24, mode: 'one_page', sabqiDays: 0 }],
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

  assert.strictEqual(h.el('quranPagePicker').value, '25');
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
  assert.strictEqual(h.el('quranPagePicker').value, '25');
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
    sabaq: { mode: 'half_page', currentPage: 1, subSlot: 0 },
    sabqiHistory: [],
    priorJuzList: []
  });
  h.setNow('2026-11-16T05:10:00+07:00');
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
  // [FIX-TEST55-WINDOW-CLAMP] normalizeScheduleBlock membatasi windowMins maksimum 480 menit (8 jam),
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
    for (const phaseFlag of [3, 4]) {
      for (const magOn of [false, true]) {
        for (const frozen of [false, true]) {
          for (const sunAudit of [false, true]) {
            const isoDay = sunAudit ? '2026-11-22' : '2026-11-16';
            const prior = phaseFlag === 4 ? [1, 2, 3, 4, 5, 6, 7, 8] : [1];
            const sabaqSeed = mode === 'ayah'
              ? { mode: 'ayah', surahNum: 2, startAyah: 154, ayahsPerDay: 5, currentPage: 24, sundayNewSabaq: false }
              : { mode, currentPage: 25, subSlot: 0, pagesPerDay: 2, sundayNewSabaq: false };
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
                hvNextJuz: 1,
                lvManzilPage: 1,
                sabaqFrozen: frozen,
                sabaqManualFrozen: frozen,
                sabaq: sabaqSeed,
                sabqiHistory: [{ unitShort: 'Halaman 23', approxPage: 23, mode: 'one_page', sabqiDays: 0 }],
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
    [3, false, 'pass', 'none', 'pass', 'pass', true, true, true],
    [3, false, 'pass', 'none', 'pass', 'repeat', true, true, false],
    [3, false, 'fail', 'none', 'pass', 'stopped', false, true, false],
    [3, false, 'pass', 'none', 'fail', 'stopped', true, false, false],
    [3, false, 'fail', 'none', 'fail', 'stopped', false, false, false],
    [3, false, 'skip', 'none', 'skip', 'stopped', false, false, false],
    [3, true,  'pass', 'pass', 'pass', 'pass', true, true, true],
    [3, true,  'pass', 'fail', 'pass', 'stopped', false, true, false],
    [3, true,  'fail', 'pass', 'pass', 'stopped', false, true, false],
    [3, true,  'pass', 'skip', 'pass', 'stopped', false, true, false],
    [3, true,  'pass', 'pass', 'fail', 'auto', true, false, false],
    [3, true,  'pass', 'fail', 'pass', 'auto', false, true, false],
    [4, true,  'pass', 'pass', 'pass', 'pass', true, true, true],
    [4, true,  'pass', 'fail', 'pass', 'stopped', false, true, false],
    [4, true,  'pass', 'skip', 'pass', 'stopped', false, true, false],
    [4, true,  'pass', 'pass', 'fail', 'stopped', true, false, false]
  ];

  for (let ci = 0; ci < cases.length; ci += 1) {
    const [phase, magOn, dMan, mMan, sab, gateAct, expManAdv, expSabAged, expSabaqAdv] = cases[ci];
    const isHv = phase === 4;
    const h = createHifzHarness({
      fixedNowIso: '2026-11-16T05:10:00+07:00',
      initialStorage: {
        [STORAGE_KEY]: {
          schemaVersion: 10,
          completedDate: '2026-11-16',
          phaseDay: 1,
          priorJuzList: isHv ? [1, 2, 3, 4, 5, 6, 7, 8] : [1, 2],
          lvMaghribEnabled: !isHv && magOn,
          lvPace: (!isHv && magOn) ? 20 : 10,
          lvManzilPage: 1,
          HighVolumeJuzPerDay: (isHv && magOn) ? 2 : 1,
          HighVolumeMaghribOn: isHv && magOn,
          hvNextJuz: 1,
          sabaq: { mode: 'one_page', currentPage: isHv ? 162 : 43, sundayNewSabaq: true },
          sabqiHistory: [{ unitShort: `Halaman ${isHv ? 161 : 42}`, approxPage: isHv ? 161 : 42, mode: 'one_page', sabqiDays: 6 }],
          // [FIX-TEST56-NO-DZUHUR] Isolasi skenario Maghrib dari DEFAULT_CUSTOM_ROUTINES (daily_dzuhur_hifz).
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
    if (isHv) {
      assert.strictEqual(st.hvNextJuz !== 1, expManAdv, `hvNextJuz salah pada kasus indeks ${ci}`);
    } else {
      assert.strictEqual(st.lvManzilPage === 1, !expManAdv, `lvManzilPage salah pada kasus indeks ${ci}`);
    }
    const startPage = isHv ? 162 : 43;
    // [FIX-TEST56-SABQI-EXPECT] Saat Sabqi menua keluar (expSabAged) sekaligus Sabaq lulus (expSabaqAdv),
    // halaman Sabaq baru langsung masuk antrean Sabqi dengan sabqiDays: 0 (length === 1, bukan 0).
    if (expSabAged && expSabaqAdv) {
      assert.strictEqual(st.sabqiHistory.length, 1, `sabqiHistory length salah pada kasus indeks ${ci}`);
      assert.strictEqual(st.sabqiHistory[0].approxPage, startPage, `sabqiHistory page salah pada kasus indeks ${ci}`);
      assert.strictEqual(st.sabqiHistory[0].sabqiDays, 0, `sabqiDays salah pada kasus indeks ${ci}`);
    } else if (expSabAged && !expSabaqAdv) {
      assert.strictEqual(st.sabqiHistory.length, 0, `sabqiHistory harus kosong pada kasus indeks ${ci}`);
    } else {
      assert.strictEqual(st.sabqiHistory.length, 1, `sabqiHistory harus tertahan pada kasus indeks ${ci}`);
      assert.strictEqual(st.sabqiHistory[0].approxPage, startPage - 1, `sabqiHistory tertahan page salah pada kasus indeks ${ci}`);
      assert.strictEqual(st.sabqiHistory[0].sabqiDays, 6, `sabqiDays tertahan salah pada kasus indeks ${ci}`);
    }
    assert.strictEqual(st.sabaq.currentPage === startPage + 1, expSabaqAdv, `sabaq.currentPage salah pada kasus indeks ${ci}`);
  }

  // 2. Pengujian sinkronisasi Pengaturan terbuka melewati rollover malam & proteksi input terfokus
  const hUi = createHifzHarness({
    fixedNowIso: '2026-11-16T08:00:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        sabaq: { mode: 'one_page', currentPage: 10 },
        priorJuzList: [1]
      }
    }
  });
  hUi.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  assert.ok(hUi.el('settingsDateMeta').textContent.includes('16 NOVEMBER 2026'));
  assert.ok(hUi.el('vizDayLabel').textContent.includes('SENIN (HARI INI)'));
  hUi.setNow('2026-11-17T08:00:00+07:00');
  assert.ok(hUi.el('settingsDateMeta').textContent.includes('17 NOVEMBER 2026'));
  assert.strictEqual(hUi.el('vizDayLabel').textContent.includes('(HARI INI)'), false);

  hUi.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  hUi.click('sabaqDropdownToggleBtn');
  hUi.el('inpSabaqPage').focus();
  hUi.el('inpSabaqPage').value = '14';
  hUi.engine.render();
  assert.strictEqual(hUi.el('inpSabaqPage').value, '14');
  hUi.window.dispatchEvent({ type: 'pagehide' });
  assert.strictEqual(hUi.getState().sabaq.currentPage, 14);

  // 3. Simulasi progresi 200 hari (melintasi Fase 3 <7 Juz -> Fase 4 >7 Juz) dengan campuran lulus, ulang Manzil,
  // ulang Sabqi, ulang Sabaq & henti Pengaturan, serta audit konservasi ketat: Manzil U Sabqi === {1 .. currentPage - 1}
  const hSim = createHifzHarness({
    fixedNowIso: '2026-11-16T05:10:00+07:00',
    initialStorage: {
      [STORAGE_KEY]: {
        schemaVersion: 10,
        completedDate: '2026-11-16',
        phaseDay: 1,
        priorJuzList: [],
        sabaq: { mode: 'one_page', currentPage: 1, sundayNewSabaq: true },
        sabqiHistory: []
      }
    }
  });
  const baseDayMs = new Date('2026-11-16T05:10:00+07:00').getTime();

  for (let d = 0; d < 200; d += 1) {
    const dayStartMs = baseDayMs + d * 86400000;
    hSim.setNow(dayStartMs);
    const before = JSON.parse(JSON.stringify(hSim.getState()));
    const prevPage = before.sabaq.currentPage;
    const prevLvPage = before.lvManzilPage;
    const prevHvJuz = before.hvNextJuz;
    const prevPhaseDay = before.phaseDay;
    const prevSabqiSnap = before.sabqiHistory;
    const hadManzil = before.hifzPhase === 4
      ? hSim.ctx.getHVContext().grad > 0
      : hSim.ctx.getLVManzilContext().pool.length > 0;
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
    assert.ok(after.sabqiHistory.length <= 7);
    assert.ok(after.sabqiHistory.every((item) => item.sabqiDays >= 0 && item.sabqiDays <= 6));

    if (before.hifzPhase === 3) {
      if (wantManzilFail) {
        assert.strictEqual(after.lvManzilPage, prevLvPage, `Hari ${d}: Manzil Fase 3 tidak boleh maju saat gagal`);
        assert.strictEqual(after.phaseDay, prevPhaseDay);
      } else if (hadManzil) {
        assert.strictEqual(after.phaseDay, prevPhaseDay + 1);
      }
    } else if (wantManzilFail) {
      assert.strictEqual(after.hvNextJuz, prevHvJuz, `Hari ${d}: Manzil Fase 4 tidak boleh maju saat gagal`);
      assert.strictEqual(after.phaseDay, prevPhaseDay);
    } else {
      assert.strictEqual(after.phaseDay, prevPhaseDay + 1);
    }

    if (wantSabqiFail) {
      assert.deepStrictEqual(
        JSON.parse(JSON.stringify(after.sabqiHistory)),
        prevSabqiSnap,
        `Hari ${d}: Sabqi tidak boleh menua atau lulus saat ULANGI SABQI BESOK`
      );
    }

    if (wantSabaqRepeat || wantManzilFail || wantSabqiFail || wantManualStop) {
      assert.strictEqual(after.sabaq.currentPage, prevPage);
    } else {
      assert.strictEqual(after.sabaq.currentPage, prevPage + 1);
    }

    const descAfter = hSim.ctx.describeCurrentSabaqUnit(after.sabaq);
    const gradSet = new Set(hSim.ctx.getGraduatedFullPages(after.sabqiHistory, descAfter, after.sabaq));
    const sabqiSet = hSim.ctx.getSabqiCoveredPageSet(after.sabqiHistory, 1, 604);
    for (const p of gradSet) {
      assert.strictEqual(sabqiSet.has(p), false, `Hari ${d}: duplikasi halaman ${p} di Manzil & Sabqi`);
    }
    assert.strictEqual(gradSet.size + sabqiSet.size, after.sabaq.currentPage - 1, `Hari ${d}: total halaman terkonservasi tidak cocok`);
    for (let pg = 1; pg < after.sabaq.currentPage; pg += 1) {
      assert.ok(gradSet.has(pg) || sabqiSet.has(pg), `Hari ${d}: halaman ${pg} hilang dari Manzil & Sabqi`);
    }
  }
  assert.strictEqual(hSim.getState().hifzPhase, 4);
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
        lvManzilPage: 1,
        hvNextJuz: 1,
        sabaq: { mode: 'one_page', currentPage: 25 },
        sabqiHistory: [],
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
  assert.strictEqual(readSched.skippedBlocks[0].reason, 'Melewati Waktu Tidur 22:00');
  assert.ok(readSched.conflicts.some((c) => c.includes('melebihi waktu tidur (22:00)')));
  assert.strictEqual(readSched.conflicts.some((c) => c.includes('21:15')), false);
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
        assert.ok(maxH >= 80 && maxH <= 256, `Tinggi max tidak valid (${maxH}) pada ${vw}x${vh}`);

        const spaceBelow = Math.max(0, vh - rectBottom - 16);
        const spaceAbove = Math.max(0, tTop - 16);
        if (spaceBelow < 256 && spaceAbove > spaceBelow) {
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
    lvManzilPage: 1,
    sabaq: { mode: 'half_page', currentPage: 45, subSlot: 0 },
    sabqiHistory: [
      { mode: 'one_page', unitShort: 'Halaman 35', approxPage: 35, sabqiDays: 6 },
      { mode: 'half_page', approxPage: 37, startLine: 1, endLine: 8, subSlot: 0, sabqiDays: 5 },
      { mode: 'one_page', unitShort: 'Halaman 39', approxPage: 39, sabqiDays: 4 },
      { mode: 'half_page', approxPage: 41, startLine: 1, endLine: 8, subSlot: 0, sabqiDays: 3 },
      { mode: 'one_page', unitShort: 'Halaman 43', approxPage: 43, sabqiDays: 2 },
      { mode: 'ayah', approxPage: 44, segments: [{ surahNum: 2, startAyah: 260, endAyah: 262 }], sabqiDays: 1 }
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
  pop.scrollTop = 180;
  pop.querySelectorAll('.cselect-option')[7].click();
  assert.strictEqual(pop.classList.contains('hidden'), true);

  // Verifikasi scrollTop di-reset ke 0 saat membuka dropdown pendek berikutnya dan state disabled Perjalanan pada #selUnifiedConflictPolicy
  h.click('quranHeaderSearchBtn');
  h.click('quranCloseBtn');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
  h.click('openUnifiedBlockEditorBtn');
  const polTrigger = h.el('selUnifiedConflictPolicy')._cselectTrigger;
  polTrigger.click();
  assert.strictEqual(pop.scrollTop, 0);
  polTrigger.click();
  h.click('toggleUnifiedCommuteBtn');
  assert.strictEqual(polTrigger.disabled, true);
  h.click('cancelUnifiedBlockBtn');
});

test('59. [AUDIT PROGRESI FIRST-POOL & RESET-OVERFLOW] Matriks 20 Hari multi_page (1–20 Hal/Hari), First-Pool Fase 4, Auto-Rollover, Stale-Text & Reset Overflow >30 Undo', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:10:00+07:00' });
  const day0Ms = new Date('2026-11-16T05:10:00+07:00').getTime();

  // 1. Sapuan menyeluruh pagesPerDay = 1..20 (190 langkah harian):
  // memastikan pembentukan kolam Manzil perdana pada Hari ke-8 SELALU mulai dari Halaman 1 (tanpa meloncati Hal. 1–10 saat ppd >= 11)
  // dan seluruh halaman 1..ppd tercakup penuh dalam putaran pertama Manzil.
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
      lvManzilPage: null,
      sabaq: { mode: 'multi_page', currentPage: 1, pagesPerDay: ppd, sundayNewSabaq: true },
      sabqiHistory: [],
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

    // Hari ke-8: gunakan ULANGI SABAQ BESOK agar sabaq.currentPage tetap <= 141 (tetap Fase 3)
    // sementara unit pertama (Hal. 1..ppd) lulus ke Manzil
    h.setNow(day0Ms + 7 * 86400000);
    assert.strictEqual(h.ctx.getLVManzilContext().pool.length, 0);
    h.click('primaryActionBtn');
    h.click('dawnStepPassBtn');
    h.click('primaryActionBtn');
    h.click('dawnStepPassBtn');
    h.click('primaryActionBtn');
    h.click('primaryActionBtn');
    h.setNow(day0Ms + 7 * 86400000 + 16 * 3600000 + 10 * 60000);
    h.click('gateFailBtn');
    assert.strictEqual(h.getState().hifzPhase, 3);
    assert.strictEqual(h.getState().lvManzilPage, 1, `ppd=${ppd} meloncati Hal. 1 pada hari perdana Manzil`);
    ppdChecks += 1;

    // Gunakan gateFailBtn selama putaran perdana agar sabaq.currentPage tetap <= 141 (tetap Fase 3 walau ppd=16..20)
    const cycleDays = Math.ceil(ppd / 10);
    const seenFirstCycle = new Set();
    for (let c = 0; c < cycleDays; c += 1) {
      const curDayMs = day0Ms + (8 + c) * 86400000;
      h.setNow(curDayMs);
      const rx = h.engine.getPrescription(3, h.getState().phaseDay, h.now());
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

  // 2. Jalur auto-rollover (applyStoppedDayProgression) pada pembentukan kolam Manzil perdana ppd=14 & wrap statis 2 hari
  h.setNow(day0Ms);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [],
    lvMaghribEnabled: false,
    lvPace: 10,
    lvManzilPage: null,
    sabaqManualFrozen: true,
    sabaqFrozenExternal: true,
    sabaqFrozenForNextDay: true,
    sabaqFrozen: true,
    sabqiDawnPassedToday: true,
    completedBlocksToday: ['primary_hifz'],
    sabaq: { mode: 'multi_page', currentPage: 99, pagesPerDay: 14, sundayNewSabaq: true },
    sabqiHistory: Array.from({ length: 7 }, (_, i) => ({
      mode: 'multi_page',
      approxPage: 1 + i * 14,
      endPage: 14 + i * 14,
      sabqiDays: 6 - i
    })),
    customRoutines: []
  });
  h.setNow(day0Ms + 86400000);
  assert.strictEqual(h.getState().lvManzilPage, 1);
  assert.deepStrictEqual(Array.from(h.engine.getPrescription(3, h.getState().phaseDay, h.now()).manzilSlice.pages), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

  // 3. Pembentukan roster perdana Fase 4 (> 7 Juz) dengan >= 2 Juz lulus bersamaan (!hadHVRosterBefore) tidak boleh melewati Juz 1
  h.setNow(day0Ms);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: false,
    hvNextJuz: null,
    sabqiDawnPassedToday: true,
    sabaq: { mode: 'one_page', currentPage: 142, sundayNewSabaq: true },
    sabqiHistory: [
      { mode: 'multi_page', approxPage: 1, endPage: 20, sabqiDays: 6 },
      { mode: 'multi_page', approxPage: 21, endPage: 40, sabqiDays: 6 },
      { unitShort: 'Halaman 41', approxPage: 41, mode: 'one_page', sabqiDays: 6 }
    ],
    customRoutines: []
  });
  h.setNow(day0Ms + 16 * 3600000 + 10 * 60000);
  h.click('gatePassBtn');
  assert.strictEqual(h.getState().hifzPhase, 4);
  assert.strictEqual(h.getState().hvNextJuz, 1);

  // 4. resetTodayBtn setelah > 30 entri undoStack mendorong manzil_freeze keluar dari tumpukan
  h.setNow(day0Ms);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1],
    lvManzilPage: 1,
    sabaq: { mode: 'one_page', currentPage: 25 },
    sabqiHistory: [{ unitShort: 'Halaman 24', approxPage: 24, mode: 'one_page', sabqiDays: 0 }]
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
    lvManzilPage: 1,
    manzilFailedToday: true,
    sabqiDawnPassedToday: true,
    sabaqFrozen: true,
    sabaq: { mode: 'one_page', currentPage: 25 },
    sabqiHistory: [{ unitShort: 'Halaman 24', approxPage: 24, mode: 'one_page', sabqiDays: 0 }],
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
      const hist = Array.from({ length: sabqiCnt }, (_, idx) => ({
        unitShort: `Halaman ${idx + 1}`,
        approxPage: idx + 1,
        mode: 'one_page',
        sabqiDays: (sabqiCnt - 1) - idx
      }));
      const sabaqSeed = { mode: 'one_page', currentPage: sabqiCnt + 1, sundayNewSabaq: true };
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
              lvManzilPage: hasManzil ? 582 : null,
              manzilFailedToday: mFail,
              sabqiFailedToday: sFail,
              sabqiDawnPassedToday: !sFail && sabqiCnt > 0,
              sabaqManualFrozen: manualStop,
              sabaqFrozenExternal: manualStop,
              sabaqFrozenForNextDay: manualStop,
              sabaqFrozen: true,
              sabaq: sabaqSeed,
              sabqiHistory: hist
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
    lvManzilPage: 22,
    manzilFailedToday: true,
    sabqiDawnPassedToday: true,
    sabaqFrozen: true,
    sabaq: { mode: 'one_page', currentPage: 5 },
    sabqiHistory: [{ unitShort: 'Halaman 4', approxPage: 4, mode: 'one_page', sabqiDays: 0 }],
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
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'SELESAI');

  h.engine.setState({ sabqiFailedToday: true, sabqiDawnPassedToday: false });
  h.engine.render();
  assert.strictEqual(h.el('prescriptionKicker').textContent, '1. ULANGI MANZIL');
  assert.strictEqual(h.el('stepperBars').classList.contains('two-steps'), true);
  assert.strictEqual(h.el('stepBar0').classList.contains('active'), true);
  assert.strictEqual(h.el('stepBar1').classList.contains('active'), false);
  h.click('primaryInlineNextBtn');
  assert.strictEqual(h.el('primaryInlineNextBtn').textContent, 'SABQI');
  h.click('primaryInlineNextBtn');
  assert.strictEqual(h.el('prescriptionKicker').textContent, '2. ULANGI SABQI');
  assert.strictEqual(h.el('stepBar1').classList.contains('active'), true);
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 4 Baris 1');
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'SELESAI');

  // 2. Audit label Phase 3 steps[0].label, manzilShort, targetShort & Phase 4 empty roster (40+ kasus)
  h.setNow('2026-12-01T05:10:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    sabaq: { mode: 'one_page', currentPage: 1 },
    sabqiHistory: []
  });
  const rxP3Empty = h.engine.getPrescription(3, 1, new Date('2026-12-06T05:10:00+07:00')); // Minggu
  assert.strictEqual(rxP3Empty.steps[0].label, '1. MANZIL (BELUM ADA)');
  assert.strictEqual(rxP3Empty.targetShort, 'Audit Minggu (Belum ada Manzil)');
  const rxP3EmptyMon = h.engine.getPrescription(3, 1, new Date('2026-12-07T05:10:00+07:00')); // Senin
  assert.strictEqual(rxP3EmptyMon.targetShort, 'Halaman 1');

  // (a) Pool kosong murni dengan 2 halaman parsial (Hal. 1 penuh 8-baris & Hal. 2 Baris 1–4 menyambung mulus):
  // tampil sebagai 1 span gabungan Hal. 1 Baris 1 -> Hal. 2 Baris 4 tanpa catatan parsial di #subStepNote
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    sabaq: { mode: 'one_page', currentPage: 10 },
    sabqiHistory: [3, 4, 5, 6, 7, 8, 9].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 0 })),
    conservedPartialSpans: {
      1: { page: 1, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' },
      2: { page: 2, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' }
    }
  });
  assert.strictEqual(h.ctx.getLVManzilContext().pool.length, 0);
  const rxP3PartialOnly = h.engine.getPrescription(3, 1, h.now());
  assert.strictEqual(rxP3PartialOnly.steps[0].label, '1. MANZIL (2 HALAMAN PARSIAL)');
  assert.ok(rxP3PartialOnly.targetShort.includes('+ Manzil Halaman 1 & 2'));
  assert.strictEqual(rxP3PartialOnly.targetShort.includes('Belum ada'), false);
  assert.strictEqual(rxP3PartialOnly.steps[0].spans.length, 1);
  assert.strictEqual(rxP3PartialOnly.steps[0].spans[0].startText, 'Hal. 1 Baris 1');
  assert.strictEqual(rxP3PartialOnly.steps[0].spans[0].finishText, 'Hal. 2 Baris 4');
  assert.strictEqual(h.el('subStepNote').classList.contains('hidden'), true);

  // (b) Pool 1 halaman penuh (Hal. 2) + parsial Hal. 1 Baris 1–8 (penuh 8-baris) + Hal. 3 Baris 1–4 menyambung mulus tanpa celah
  // menjadi 1 span (Hal. 1 Baris 1 -> Hal. 3 Baris 4), sementara bila Hal. 1 Baris 1–4 (ada celah 5–8) terpisah menjadi 2 span.
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    sabaq: { mode: 'one_page', currentPage: 11 },
    sabqiHistory: [4, 5, 6, 7, 8, 9, 10].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 0 })),
    conservedPartialSpans: {
      1: { page: 1, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' },
      3: { page: 3, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' }
    }
  });
  assert.deepStrictEqual(Array.from(h.ctx.getLVManzilContext().pool), [2]);
  const rxP3MixedGap = h.engine.getPrescription(3, 1, h.now());
  assert.strictEqual(rxP3MixedGap.steps[0].label, '1. MANZIL (1 HALAMAN)');
  assert.strictEqual(rxP3MixedGap.targetShort, 'Halaman 11 + Manzil Halaman 2 + halaman 1 & halaman 3');
  assert.strictEqual(rxP3MixedGap.steps[0].spans.length, 2);
  assert.strictEqual(rxP3MixedGap.steps[0].spans[0].startText, 'Hal. 1 Baris 1');
  assert.strictEqual(rxP3MixedGap.steps[0].spans[0].finishText, 'Hal. 1 Baris 4');
  assert.strictEqual(rxP3MixedGap.steps[0].spans[1].startText, 'Hal. 2 Baris 1');
  assert.strictEqual(rxP3MixedGap.steps[0].spans[1].finishText, 'Hal. 3 Baris 4');
  assert.strictEqual(h.el('subStepNote').classList.contains('hidden'), true);

  // (c) Phase 3 leadAttached & Phase 3 Maghrib split: tiap rentang terpisah tampil di layarnya sendiri; #subStepNote hanya memuat info Maghrib
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    lvMaghribEnabled: false,
    lvPace: 10,
    lvManzilPage: 2,
    sabaq: { mode: 'one_page', currentPage: 19 },
    sabqiHistory: [12, 13, 14, 15, 16, 17, 18].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 0 })),
    conservedPartialSpans: { 1: { page: 1, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' } }
  });
  const rxP3LeadOnly = h.engine.getPrescription(3, 1, h.now());
  assert.strictEqual(rxP3LeadOnly.steps[0].spans.length, 2);
  assert.strictEqual(h.el('subStepNote').classList.contains('hidden'), true);

  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    lvMaghribEnabled: true,
    lvPace: 20,
    lvManzilPage: 2,
    completedBlocksToday: ['primary_hifz'],
    sabaq: { mode: 'one_page', currentPage: 30 },
    sabqiHistory: [23, 24, 25, 26, 27, 28, 29].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 0 })),
    conservedPartialSpans: {
      1: { page: 1, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' },
      14: { page: 14, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' }
    },
    customRoutines: []
  });
  const rxP3MagLead = h.engine.getPrescription(3, 1, h.now());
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

  // (d) Phase 4 (1 Juz/hari, Maghrib OFF & ON) dengan parsial internal -> 2 span bersih tanpa catatan Termasuk di #subStepNote
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [2, 3, 4, 5, 6, 7, 8, 9],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: false,
    hvNextJuz: 1,
    sabaq: { mode: 'one_page', currentPage: 29 },
    sabqiHistory: [22, 23, 24, 25, 26, 27, 28].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 0 })),
    conservedPartialSpans: { 5: { page: 5, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' } }
  });
  const rxP4GapSpans = h.engine.getPrescription(4, 1, h.now());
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
    hvNextJuz: 1,
    completedBlocksToday: ['primary_hifz'],
    sabaq: { mode: 'one_page', currentPage: 29 },
    sabqiHistory: [22, 23, 24, 25, 26, 27, 28].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 0 })),
    conservedPartialSpans: { 15: { page: 15, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' } },
    customRoutines: []
  });
  const rxP4MagInternal = h.engine.getPrescription(4, 1, h.now());
  assert.strictEqual(rxP4MagInternal.steps[0].spans.length, 1);
  assert.strictEqual(rxP4MagInternal.maghribPart.spans.length, 2);
  assert.strictEqual(rxP4MagInternal.maghribPart.spans[0].finishText, 'Hal. 15 Baris 4');
  assert.strictEqual(rxP4MagInternal.maghribPart.spans[1].startText, 'Hal. 16 Baris 1');
  h.setNow('2026-12-01T18:35:00+07:00');
  assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'hv_maghrib_manzil');
  assert.strictEqual(h.el('blockProtocol').classList.contains('hidden'), true);
  h.setNow('2026-12-01T05:10:00+07:00');

  // Sapuan split Maghrib Phase 3: poolSize 2..25 x lvPace [10, 20] -> header Step 1 Subuh menampilkan porsi Subuh yang sebenarnya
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
        lvManzilPage: 1,
        sabaq: { mode: 'one_page', currentPage: poolSize + 8 },
        sabqiHistory: Array.from({ length: 7 }, (_, i) => ({
          unitShort: `Halaman ${poolSize + 1 + i}`,
          approxPage: poolSize + 1 + i,
          mode: 'one_page',
          sabqiDays: 0
        })),
        conservedPartialSpans: {}
      });
      assert.strictEqual(h.ctx.getLVManzilContext().pool.length, gradPages.length);
      const rxSplit = h.engine.getPrescription(3, 1, h.now());
      const expectedDawnCount = Math.ceil(Math.min(poolSize, pace) / 2);
      assert.strictEqual(rxSplit.steps[0].label, `1. MANZIL (${expectedDawnCount} HALAMAN · SUBUH)`);
      splitLabelChecks += 1;
    }
  }
  assert.strictEqual(splitLabelChecks, 48);

  // Phase 4 dengan roster kosong (hv.count === 0) tidak boleh memunculkan 'Manzil Belum ada Juz di Manzil'
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    sabaq: { mode: 'one_page', currentPage: 142 },
    sabqiHistory: [{ unitShort: 'Halaman 1', approxPage: 1, mode: 'one_page', sabqiDays: 0 }]
  });
  const rxP4EmptySun = h.engine.getPrescription(4, 1, new Date('2026-12-06T05:10:00+07:00'));
  assert.strictEqual(rxP4EmptySun.steps[0].label, '1. MANZIL (BELUM ADA)');
  assert.strictEqual(rxP4EmptySun.targetShort, 'Audit Minggu (Belum ada Manzil)');
  const rxP4EmptyMon = h.engine.getPrescription(4, 1, new Date('2026-12-07T05:10:00+07:00'));
  assert.strictEqual(rxP4EmptyMon.targetShort, 'Halaman 142');

  // 3. #timerModeLabel saat timer habis di Langkah 0/1 (PILIH HASIL), Langkah 2 (TANDAI SELESAI), Maghrib Manzil (PILIH HASIL + LockScreen), dan timer kustom
  // [FIX-TEST60-CUSTOM-WINDOW] Beri windowMins: 40 (14:00–14:40) untuk timer 30 menit agar pada pukul 14:30:00 blok strict masih berada dalam rentang [start, end).
  h.setNow('2026-12-01T05:00:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [1, 2],
    lvMaghribEnabled: true,
    lvPace: 20,
    lvManzilPage: 1,
    sabaq: { mode: 'one_page', currentPage: 43 },
    sabqiHistory: [{ unitShort: 'Halaman 42', approxPage: 42, mode: 'one_page', sabqiDays: 0 }],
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
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), true);
  assert.strictEqual(h.el('liveTimer').classList.contains('is-expired'), true);
  assert.strictEqual(h.el('liveTimer').textContent, '00:00');
  h.tick(); // Uji fast-path renderHeartbeat() mempertahankan status habis & sembunyi label
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), true);
  assert.strictEqual(h.el('liveTimer').classList.contains('is-expired'), true);

  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  h.setNow('2026-12-01T06:00:00+07:00');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), true);
  assert.strictEqual(h.el('liveTimer').classList.contains('is-expired'), true);

  h.click('dawnStepPassBtn');
  h.click('primaryActionBtn');
  h.setNow('2026-12-01T06:30:00+07:00');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), true);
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
  // Pastikan sabqiHistory mulai dari Halaman 1 agar benar-benar belum ada halaman yang lulus ke Manzil (pool = []).
  h.setNow('2026-12-01T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-12-01',
    priorJuzList: [],
    manzilFailedToday: true,
    sabqiDawnPassedToday: true,
    sabaqFrozen: true,
    sabaq: { mode: 'one_page', currentPage: 2 },
    sabqiHistory: [{ unitShort: 'Halaman 1', approxPage: 1, mode: 'one_page', sabqiDays: 0 }]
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
    sabaq: { mode: 'one_page', currentPage: 5 },
    sabqiHistory: []
  });
  assert.strictEqual(h.el('hifzPrescriptionText').textContent.includes('Sabqi diulang besok'), false);
  assert.strictEqual(h.el('hifzPrescriptionText').textContent, 'Manzil maju.');
  assert.strictEqual(h.el('freezeReasonText').textContent, 'SABAQ DIHENTIKAN');
  assert.strictEqual(h.el('freezeDayText').textContent, 'UBAH DI PENGATURAN');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  assert.strictEqual(h.el('sabaqProgressHint').textContent, '');
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').disabled, false);
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // 5. Matriks #lvSlotHint, #hvSlotHint, #prayerTimingHint (2 mode program x 2 sumber shalat x 2 fase x 2 Maghrib = 16 kombinasi)
  let hintChecks = 0;
  for (const hifzOn of [false, true]) {
    for (const pSrc of ['manual', 'gps']) {
      for (const phaseFlag of [3, 4]) {
        for (const magOn of [false, true]) {
          h.engine.resetState({
            schemaVersion: 10,
            completedDate: '2026-12-01',
            hifzEnabled: hifzOn,
            prayerSource: pSrc,
            priorJuzList: phaseFlag === 4 ? [1, 2, 3, 4, 5, 6, 7, 8] : [1],
            lvMaghribEnabled: magOn,
            lvPace: magOn ? 20 : 10,
            HighVolumeJuzPerDay: 1,
            HighVolumeMaghribOn: magOn,
            lvManzilPage: 1,
            hvNextJuz: 1,
            sabaq: { mode: 'one_page', currentPage: phaseFlag === 4 ? 162 : 25 }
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
    assert.strictEqual(h.el('stateLabel').textContent, 'AKTIF · 05:00 → 05:30');
    assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), true);
    assert.strictEqual(h.el('timersGrid').classList.contains('is-single'), true);
    assert.strictEqual(h.engine.getSelection(h.now()).targetSecs, (30 - m) * 60);
  }
  // Lewat batas timer (05:40 tanpa klik selesai): batas akhir meluas ke 05:40.
  // shift_pagi (startGated: true) mulai tepat pukul 05:40 karena 05:40 >= 05:40 (tanpa overlap),
  // sedangkan blok startGated: false yang asal mulainya bertabrakan (< 05:40) tergeser dengan jeda 5m ke 05:45.
  h.setNow('2026-11-16T05:40:00+07:00');
  const schedOver = h.engine.getSchedule(h.now());
  assert.strictEqual(schedOver.blocks.find((b) => b.id === 'primary_hifz').end, '05:40');
  assert.strictEqual(schedOver.blocks.find((b) => b.id === 'shift_pagi').start, '05:40');
  assert.strictEqual(h.el('stateLabel').textContent, 'AKTIF · 05:00 → 05:40');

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
  assert.strictEqual(hBanner.el('stateLabel').textContent, 'BERGESER · 20:38 → 22:08');
  assert.strictEqual(hBanner.el('timerModeLabel').classList.contains('hidden'), true);
  assert.strictEqual(hBanner.el('timerModeLabel').textContent, '');
  assert.strictEqual(hBanner.el('windowSubtimerKicker').textContent, 'RENTANG 90 MENIT');
  assert.strictEqual(hBanner.el('primaryActionBtn').textContent, 'MULAI LANGKAH 1');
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
  assert.strictEqual(hBanner.el('stateLabel').textContent, 'BERIKUTNYA · 04:45 → 06:15');
  hBanner.setInput('inpSubuh', '04:45');
  hBanner.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Cek status TERKUNCI (22:05), BERIKUTNYA (04:45 saat Subuh 04:45), BESOK (21:30 setelah gate), & presleep_gate tanpa #blockProtocol berulang
  hBanner.setNow('2026-11-16T22:05:00+07:00');
  assert.strictEqual(hBanner.el('stateLabel').textContent, 'TERKUNCI · 22:00 → 04:30');
  hBanner.setNow('2026-11-16T04:45:00+07:00');
  assert.strictEqual(hBanner.el('stateLabel').textContent, 'BERIKUTNYA · 05:00 → 06:30');
  hBanner.engine.setState({ completedBlocksToday: ['primary_hifz'], sabaqFrozen: false, sabaqManualFrozen: false, manzilDawnPassedToday: true, sabqiDawnPassedToday: true, customRoutines: [] });
  hBanner.setNow('2026-11-16T21:20:00+07:00');
  assert.strictEqual(hBanner.el('blockProtocol').classList.contains('hidden'), true);
  hBanner.click('gatePassBtn');
  hBanner.setNow('2026-11-16T21:30:00+07:00');
  assert.strictEqual(hBanner.el('stateLabel').textContent, 'BESOK · 05:00 → 06:30');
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
        sabaq: mode === 'ayah'
          ? { mode: 'ayah', surahNum: 2, startAyah: 1, ayahsPerDay: 5, currentPage: 2 }
          : { mode, currentPage: 2, pagesPerDay: 2 },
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
    sabaq: { mode: 'one_page', targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, currentPage: 588 },
    sabqiHistory: [585, 586, 587].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' }))
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('selSabaqTargetJuz', '29');
  assert.strictEqual(h.el('confirmJuzSwitchOverlay').classList.contains('hidden'), true);
  assert.strictEqual(h.getState().sabaq.targetJuz, 29);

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
  h.engine.setState({ sabaq: { mode: 'one_page', targetJuz: 29, rangeStartPage: 562, rangeEndPage: 581, currentPage: 581, targetCompleted: true } });
  h.engine.render();
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'TARGET BACAAN SELESAI');
  assert.ok(h.el('blockProtocol').textContent.includes('Target Juz 29 selesai'));

  h.engine.setState({ sabaq: { mode: 'one_page', currentPage: 604, sabaqCompleted: true } });
  h.engine.render();
  assert.strictEqual(h.el('prescriptionKicker').textContent, 'KHATAM 30 JUZ SELESAI');
  assert.ok(h.el('blockProtocol').textContent.includes('Khatam 30 Juz selesai'));

  // Mode Hafalan Langkah 3 saat target selesai -> Pembaca menampilkan 'Aktif: Sabaq (selesai)', bukan '(kosong)'
  h.engine.setState({
    hifzEnabled: true,
    primarySubStep: 2,
    sabaq: { mode: 'one_page', targetJuz: 29, rangeStartPage: 562, rangeEndPage: 581, currentPage: 581, targetCompleted: true },
    sabqiHistory: [{ unitShort: 'Halaman 581', approxPage: 581, mode: 'one_page', sabqiDays: 0 }]
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.ok(h.el('quranLocationStatus').textContent.includes('Aktif: Sabaq (selesai)'));
  h.click('quranHeaderSearchBtn');
  h.click('quranCloseBtn');

  // 3. Transisi tengah hari Mode Bacaan -> Mode Hafalan setelah Bacaan Subuh selesai:
  // primary_hifz terbuka kembali agar Manzil, Sabqi & Sabaq dapat dijalankan dan dinilai hari itu juga.
  const hTrans = createAppHarness({ fixedNowIso: '2026-11-16T05:10:00+07:00' });
  hTrans.click('primaryActionBtn');
  hTrans.click('primaryActionBtn');
  assert.ok(hTrans.getState().completedBlocksToday.includes('primary_hifz'));
  assert.strictEqual(hTrans.getState().sabaq.subSlot, 1);

  hTrans.setNow('2026-11-16T08:00:00+07:00');
  hTrans.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  hTrans.click('hifzModeToggleBtn');
  hTrans.click('manzilDropdownToggleBtn');
  hTrans.click('priorJuzCheckbox_30');
  hTrans.engine.setState({
    sabqiHistory: [{ mode: 'half_page', approxPage: 1, startLine: 2, endLine: 5, subSlot: 0, sabqiDays: 0 }]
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
  assert.strictEqual(hTrans.getState().sabaq.currentPage, 2);
  assert.strictEqual(hTrans.getState().sabaq.subSlot, 0);
  assert.strictEqual(hTrans.getState().lvManzilPage, 592);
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

  // 1. Pembukaan kunci sabaqFreezeToggleBtn setelah target gagal di Subuh dihapus dari Pengaturan (+ Undo)
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [30],
    sabaq: { mode: 'one_page', currentPage: 1 },
    sabqiHistory: [],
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
  assert.strictEqual(h.el('freezeReasonText').textContent, 'SABAQ DIHENTIKAN');
  assert.strictEqual(h.el('freezeDayText').textContent, 'UBAH DI PENGATURAN');
  assert.strictEqual(h.el('sabaqFreezeToggleBtn').disabled, false);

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
    sabaq: { mode: 'one_page', rangeStartPage: 1, rangeEndPage: 21, currentPage: 5 },
    sabqiHistory: [{ unitShort: 'Halaman 4', approxPage: 4, mode: 'one_page', sabqiDays: 0 }],
    customRoutines: []
  });
  h.click('primaryActionBtn');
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
    hvNextJuz: 9,
    sabaq: { mode: 'one_page', currentPage: 164 },
    sabqiHistory: [{ unitShort: 'Halaman 163', approxPage: 163, mode: 'one_page', sabqiDays: 0 }],
    conservedPartialSpans: { 162: { page: 162, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' } }
  });
  const rxP4SinglePartial = h.engine.getPrescription(4, 1, h.now());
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
    hvNextJuz: 9,
    primarySubStep: 0,
    sabaq: { mode: 'one_page', currentPage: 165 },
    sabqiHistory: [{ unitShort: 'Halaman 164', approxPage: 164, mode: 'one_page', sabqiDays: 0 }],
    conservedPartialSpans: {
      162: { page: 162, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' },
      163: { page: 163, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' }
    }
  });
  const rxP4MultiOnlyPartial = h.engine.getPrescription(4, 1, h.now());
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
  assert.strictEqual(h.el('quranPagePicker').value, '162');
  const p162Active = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line.is-current-line').map((el) => Number(el.dataset.line));
  assert.deepStrictEqual(p162Active, [1, 2, 3, 4, 5, 6, 7, 8]);
  h.click('quranNextPageBtn');
  assert.strictEqual(h.el('quranPagePicker').value, '163');
  const p163Active = h.el('quranAyahList').querySelectorAll('.quran-mushaf-line.is-current-line').map((el) => Number(el.dataset.line));
  assert.deepStrictEqual(p163Active, [1, 2, 3, 4]);
  h.click('quranHeaderSearchBtn');
  h.click('quranCloseBtn');

  // 2 Juz/hari: trailing partial di akhir Juz 1 (Hal. 21 Baris 1-8) tidak diulang di j1PartialNote karena sudah tampil di SELESAI
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 2,
    HighVolumeMaghribOn: true,
    hvNextJuz: 1,
    sabaq: { mode: 'one_page', currentPage: 29 },
    sabqiHistory: [22, 23, 24, 25, 26, 27, 28].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 0 })),
    conservedPartialSpans: { 21: { page: 21, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' } }
  });
  const rx2JuzTrail = h.engine.getPrescription(4, 1, h.now());
  assert.strictEqual(rx2JuzTrail.steps[0].finishText, 'Hal. 21 Baris 8');
  assert.strictEqual(rx2JuzTrail.hvRange.j1PartialNote, '');
  assert.strictEqual(rx2JuzTrail.steps[0].cue, 'Maghrib · Juz 2 · Halaman 22–41.');

  // 3. Simulasi 150 hari lintas-mode (quarter_page -> half_page -> ayah -> one_page) dengan gagal acak deterministik & audit konservasi penuh
  const day0Ms = new Date('2026-11-16T05:10:00+07:00').getTime();
  h.setNow(day0Ms);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [],
    sabaq: { mode: 'quarter_page', currentPage: 1, subSlot: 0, ayahsPerDay: 5, sundayNewSabaq: false },
    sabqiHistory: [],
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
    const isSundayAudit = new Date(dayStartMs).getDay() === 0 && !before.sabaq.sundayNewSabaq;
    const hasManzil = before.hifzPhase === 4
      ? h.ctx.getHVContext().grad > 0
      : h.ctx.getLVManzilContext().pool.length > 0;
    const hasSabqi = before.sabqiHistory.length > 0;

    const failManzil = (d % 17 === 4) && hasManzil;
    const failSabqi = !failManzil && (d % 19 === 6) && hasSabqi;
    const failSabaq = !failManzil && !failSabqi && !isSundayAudit && (d % 13 === 5);
    const prevPage = before.sabaq.currentPage;
    const prevSlot = before.sabaq.subSlot;
    const prevSurah = before.sabaq.surahNum;
    const prevAyah = before.sabaq.startAyah;
    const prevSabqiSnap = before.sabqiHistory;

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
    assert.ok(after.sabqiHistory.length <= 7);
    assert.ok(after.sabqiHistory.every((x) => x.sabqiDays >= 0 && x.sabqiDays <= 6));
    if (failSabqi) assert.deepStrictEqual(JSON.parse(JSON.stringify(after.sabqiHistory)), prevSabqiSnap);
    if (failManzil || failSabqi || failSabaq || isSundayAudit) {
      assert.strictEqual(after.sabaq.currentPage, prevPage);
      assert.strictEqual(after.sabaq.subSlot, prevSlot);
      assert.strictEqual(after.sabaq.surahNum, prevSurah);
      assert.strictEqual(after.sabaq.startAyah, prevAyah);
    }

    const descAfter = h.ctx.describeCurrentSabaqUnit(after.sabaq);
    const gradSet = new Set(h.ctx.getGraduatedFullPages(after.sabqiHistory, descAfter, after.sabaq));
    const sabqiSet = h.ctx.getSabqiCoveredPageSet(after.sabqiHistory, 1, 604);
    const partialsAfter = h.ctx.getAllPartialPageSpans(after.sabqiHistory, descAfter);
    const partialSet = new Set(partialsAfter.map((ps) => ps.page));

    for (const gp of gradSet) {
      assert.strictEqual(sabqiSet.has(gp), false, `Hari ${d}: halaman ${gp} duplikat di Manzil dan Sabqi`);
      assert.strictEqual(partialSet.has(gp), false, `Hari ${d}: halaman ${gp} duplikat di Manzil penuh dan parsial`);
      if (!after.sabaq.sabaqCompleted && !after.sabaq.targetCompleted) {
        assert.ok(gp < after.sabaq.currentPage, `Hari ${d}: halaman ${gp} bocor melewati posisi Sabaq ${after.sabaq.currentPage}`);
      }
    }
    partialsAfter.forEach((ps) => {
      assert.ok(ps.page <= after.sabaq.currentPage, `Hari ${d}: parsial ${ps.page} melewati Sabaq ${after.sabaq.currentPage}`);
      const activeOnPg = (after.sabqiHistory || [])
        .map((x) => h.ctx.normalizeSabqiRecord(x, null))
        .filter((x) => x && x.startPage <= ps.page && ps.page <= x.endPage);
      if (ps.from && ps.to) {
        const psStartCum = h.ctx.getCumulativeAyahIndex(ps.from.s, ps.from.a);
        const psEndCum = h.ctx.getCumulativeAyahIndex(ps.to.s, ps.to.a);
        activeOnPg.forEach((sabItem) => {
          h.ctx.getSabqiItemCumRanges(sabItem).forEach((sr) => {
            assert.strictEqual(psStartCum <= sr.endCum && sr.startCum <= psEndCum, false,
              `Hari ${d}: parsial ayah hal. ${ps.page} tumpang tindih dengan Sabqi`);
          });
        });
      } else {
        const psStartLn = h.ctx.getPartialStartLine(ps);
        const psEndLn = h.ctx.getPartialEndLine(ps);
        activeOnPg.filter((x) => x.mode !== 'ayah').forEach((sabItem) => {
          const sr = (sabItem.mode === 'one_page' || sabItem.mode === 'multi_page')
            ? { startLine: 1, endLine: h.ctx.getPageLineBounds(ps.page).totalLines }
            : h.ctx.getSabqiLineRange(sabItem);
          assert.strictEqual(psStartLn <= sr.endLine && sr.startLine <= psEndLn, false,
            `Hari ${d}: parsial baris hal. ${ps.page} (${psStartLn}-${psEndLn}) tumpang tindih dengan Sabqi (${sr.startLine}-${sr.endLine})`);
        });
      }
    });
    for (let pg = 1; pg < after.sabaq.currentPage; pg += 1) {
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
  assert.strictEqual(timersGridEl.children[1].id, 'windowSubtimerBox');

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
      lvManzilPage: 1,
      sabaq: { mode: 'one_page', currentPage: 22 },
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
  const subtimerKickerCss = htmlSource.match(/(?:^|\n)\s*\.window-subtimer-kicker\s*\{[\s\S]*?\}/);
  assert.ok(subtimerKickerCss && /font-family:\s*var\(--font-mono\)/i.test(subtimerKickerCss[0]));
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
  assert.ok(navLabelCss && /transition:\s*opacity\b[^;]*transform\b/i.test(navLabelCss[0]) && !/(?:max-width|padding|gap)/i.test(navLabelCss[0].match(/transition:[^;]+/i)[0]));

  // 4. Transisi Hifz UPCOMING (continuous kiri->kanan) -> ACTIVE Hifz Dawn (discrete 3-step) -> Non-Target (Tier 1 61m continuous kanan->kiri + fast-path hh:mm:ss->mm:ss) -> Dzuhur Hifz -> Sleep Lock
  h.setNow('2026-11-16T04:40:00+07:00');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), false);
  assert.strictEqual(h.el('timerModeLabel').textContent, 'MULAI DALAM');
  assert.strictEqual(h.el('timersGrid').classList.contains('is-single'), false);
  assert.strictEqual(h.el('stepperBars').classList.contains('hidden'), false);
  assert.strictEqual(h.el('stepperBars').classList.contains('is-continuous'), true);
  assert.strictEqual(h.el('stepBarFill').style.width, '66.67%');
  h.flushTimeouts(3000);
  h.tick();
  assert.strictEqual(h.el('stepBarFill').style.width, '67.00%');
  assert.strictEqual(h.el('shellBlockFixed').classList.contains('hidden'), false);

  h.setNow('2026-11-16T04:45:00+07:00');
  assert.strictEqual(h.el('timerModeLabel').classList.contains('hidden'), true);
  assert.strictEqual(h.el('stepperBars').classList.contains('is-continuous'), false);
  assert.strictEqual(h.el('liveTimer').textContent, '30:00');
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
  assert.strictEqual(h.el('stepBarFill').style.width, '100.00%');
  assert.strictEqual(h.el('shellBlockFixed').classList.contains('hidden'), true);
  assert.strictEqual(h.el('blockProtocol').classList.contains('hidden'), false);

  h.click('primaryActionBtn');
  h.setNow('2026-11-16T09:01:28+07:00');
  assert.strictEqual(h.el('liveTimer').textContent, '01:00:02');
  assert.strictEqual(h.el('stepBarFill').style.width, '98.42%');
  h.flushTimeouts(3000);
  h.tick();
  assert.strictEqual(h.el('liveTimer').textContent, '59:59');
  assert.strictEqual(h.el('stepBarFill').style.width, '98.33%');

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
  assert.strictEqual(h.el('stepBarFill').style.width, '0.00%');
  h.setNow('2026-11-17T01:15:00+07:00');
  assert.strictEqual(h.el('stepperBars').classList.contains('is-continuous'), true);
  assert.strictEqual(h.el('stepBarFill').style.width, '50.00%');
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

  // 1. Bug #2: Sebelum quran-mushaf.json dimuat, sabaq ayah 1:4 di Hal. 1 (Baris 5) tidak boleh membocorkan Baris 2-5 (Atas) ke Manzil
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'ayah', surahNum: 1, startAyah: 4, ayahsPerDay: 2, currentPage: 1 },
    sabqiHistory: [],
    conservedPartialSpans: { 1: { page: 1, startLine: 2, endLine: 5, from: null, to: null, label: 'Baris 2–5' } }
  });
  assert.deepStrictEqual(h.ctx.getAllPartialPageSpans([], h.getState().sabaq), []);
  h.engine.setState({ sabaq: { mode: 'ayah', surahNum: 1, startAyah: 5, ayahsPerDay: 2, currentPage: 1 } });
  const beforeFetchPartials = h.ctx.getAllPartialPageSpans([], h.getState().sabaq);
  const beforeFetch582Start = h.ctx.getPartialStartLine({ page: 582, from: { s: 78, a: 1 } });
  assert.strictEqual(beforeFetchPartials.length, 1);
  assert.strictEqual(beforeFetch582Start, 3);

  // Muat quran-mushaf.json lalu tutup pembaca & pastikan hasil domain identik sebelum vs. sesudah fetch
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  h.click('quranHeaderSearchBtn');
  h.click('quranCloseBtn');
  assert.deepStrictEqual(h.ctx.getAllPartialPageSpans([], h.getState().sabaq), beforeFetchPartials);
  assert.strictEqual(h.ctx.getPartialStartLine({ page: 582, from: { s: 78, a: 1 } }), beforeFetch582Start);

  // 2. Bug #1: 13 hari alur tombol UI penuh mode ayah (5 ayat/hari) di Juz 30 Hal. 582 (30 ayat) pada Fase 4 split Maghrib
  const day0Ms = new Date('2026-11-16T05:10:00+07:00').getTime();
  h.setNow(day0Ms);
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: true,
    hvNextJuz: 30,
    sabaq: {
      mode: 'ayah',
      targetJuz: 30,
      rangeStartPage: 582,
      rangeEndPage: 604,
      surahNum: 78,
      startAyah: 1,
      targetStartSurahNum: 78,
      targetStartAyah: 1,
      targetEndSurahNum: 114,
      targetEndAyah: 6,
      ayahsPerDay: 5,
      currentPage: 582,
      sundayNewSabaq: true
    },
    sabqiHistory: [],
    customRoutines: []
  });

  for (let d = 0; d < 13; d += 1) {
    const curStartMs = day0Ms + d * 86400000;
    h.setNow(curStartMs);

    if (d === 8) {
      // Hari ke-9 (setelah item hari ke-1 78:1-5 menyelesaikan 7 hari Sabqi & bergraduasi pada akhir hari ke-8):
      // onlyPartialPage Hal. 582 aktif di Manzil; pastikan Baris 1-2 (judul Surah/Basmalah) TIDAK dipilih!
      h.engine.setState({ hvNextJuz: 30 });
      const rx9 = h.engine.getPrescription(4, h.getState().phaseDay, h.now());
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

    h.setNow(curStartMs + 13 * 3600000 + 20 * 60000); // 18:30 Manzil Maghrib
    assert.strictEqual(h.engine.getSelection(h.now()).block.id, 'hv_maghrib_manzil');
    h.click('primaryActionBtn');
    h.click('dawnStepPassBtn');

    h.setNow(curStartMs + 16 * 3600000 + 10 * 60000); // 21:20 Gate
    h.click('gatePassBtn');
  }

  // Setelah Hari ke-13 (item terakhir Hal. 582 78:26-30 lulus ke Manzil), Hal. 582 menjadi halaman penuh di Juz 30
  const stAfter13 = h.getState();
  assert.strictEqual(stAfter13.conservedPartialSpans[582], undefined);
  const hvCtx13 = h.ctx.getHVContext();
  const juz30Roster = h.ctx.getHighVolumeMemorizedJuzList(
    hvCtx13.grad, hvCtx13.partial, hvCtx13.priorList, hvCtx13.targetRange, hvCtx13.conservedMap, hvCtx13.sabqiPages
  ).find((j) => j.juz === 30);
  assert.ok(juz30Roster && juz30Roster.pages === '582' && (!juz30Roster.partialSpans || juz30Roster.partialSpans.length === 0));

  // 3. Upgrade otomatis Fase 3 -> Fase 4 ketika priorJuzList = [1..7] (141 hal) dan targetJuz = 8 menuntaskan Sabqi terakhir
  h.setNow('2026-11-16T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 2,
    priorJuzList: [1, 2, 3, 4, 5, 6, 7],
    lvManzilPage: 21,
    hvNextJuz: null,
    manzilDawnPassedToday: true,
    sabqiDawnPassedToday: true,
    sabaq: {
      mode: 'one_page',
      targetJuz: 8,
      rangeStartPage: 142,
      rangeEndPage: 161,
      currentPage: 161,
      targetCompleted: true
    },
    sabqiHistory: [{ mode: 'multi_page', approxPage: 142, endPage: 161, sabqiDays: 6 }],
    customRoutines: []
  });
  assert.strictEqual(h.getState().hifzPhase, 3);
  h.click('gatePassBtn');
  assert.deepStrictEqual(Array.from(h.getState().priorJuzList), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.strictEqual(h.getState().hifzPhase, 4);
  assert.strictEqual(h.getState().hvNextJuz, 1);

  // 4. Multi-day skip rollover (2026-11-16 -> 2026-11-19) pada hari terhenti + normalisasi state & impor legacy prayerSource: 'fixed' -> 'manual'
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
        lvManzilPage: 1,
        manzilDawnPassedToday: true,
        sabqiFailedToday: true,
        sabaqFrozen: true,
        sabaqFrozenForNextDay: false,
        sabaq: { mode: 'one_page', currentPage: 25 },
        sabqiHistory: [{ unitShort: 'Halaman 24', approxPage: 24, mode: 'one_page', sabqiDays: 6 }]
      }
    }
  });
  assert.strictEqual(hLegacy.getState().prayerSource, 'manual');
  assert.strictEqual(hLegacy.getState().manualPrayerTimes.subuh, '04:25');
  assert.strictEqual(hLegacy.getState().lvManzilPage, 11);
  assert.strictEqual(hLegacy.getState().sabqiHistory.length, 1);
  assert.strictEqual(hLegacy.getState().sabaqFrozen, false);
  assert.strictEqual(hLegacy.getState().gateResultToday, null);

  const fi = hLegacy.el('importScheduleFileInput');
  fi.files = [{
    _text: JSON.stringify({
      schemaVersion: 10,
      customRoutines: [],
      prayerSettings: {
        prayerSource: 'fixed',
        manualPrayerTimes: { subuh: '04:20', dzuhur: '11:45', ashar: '15:05', maghrib: '17:50', isya: '19:02' }
      }
    })
  }];
  fi.dispatchEvent({ type: 'change', target: fi });
  assert.strictEqual(hLegacy.getState().prayerSource, 'manual');
  assert.strictEqual(hLegacy.getState().manualPrayerTimes.subuh, '04:20');

  // 5. Bug A, B, C: Perluasan rangeEndPage di mode ayah setelah targetCompleted (tengah Hal. 23 & batas bersama Juz 3 3:92),
  // synthesizePreviousSabaqUnit dengan targetCompleted=true, dan pembersihan undoStack saat ganti Mode Bacaan <-> Hafalan
  h.setNow('2026-11-16T05:00:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: {
      mode: 'ayah',
      surahNum: 2,
      startAyah: 148,
      targetStartSurahNum: 2,
      targetStartAyah: 146,
      targetEndSurahNum: 2,
      targetEndAyah: 148,
      rangeStartPage: 23,
      rangeEndPage: 23,
      currentPage: 23,
      targetCompleted: true
    }
  });
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
  h.setInput('inpSabaqRangeEnd', '25');
  assert.strictEqual(h.getState().sabaq.surahNum, 2);
  assert.strictEqual(h.getState().sabaq.startAyah, 149);
  assert.strictEqual(h.getState().sabaq.currentPage, 23);
  assert.strictEqual(h.getState().sabaq.targetCompleted, false);

  h.engine.setState({
    sabaq: {
      mode: 'ayah',
      targetJuz: 3,
      rangeStartPage: 42,
      rangeEndPage: 61,
      surahNum: 3,
      startAyah: 92,
      targetStartSurahNum: 2,
      targetStartAyah: 253,
      targetEndSurahNum: 3,
      targetEndAyah: 92,
      currentPage: 61,
      targetCompleted: true
    }
  });
  h.setInput('inpSabaqRangeEnd', '65');
  assert.strictEqual(h.getState().sabaq.surahNum, 3);
  assert.strictEqual(h.getState().sabaq.startAyah, 93);
  assert.strictEqual(h.getState().sabaq.currentPage, 62);
  assert.strictEqual(h.getState().sabaq.targetCompleted, false);

  const synthPrev = h.ctx.synthesizePreviousSabaqUnit({ mode: 'one_page', currentPage: 5, targetCompleted: true }, 1);
  assert.strictEqual(synthPrev.currentPage, 4);
  assert.strictEqual(synthPrev.targetCompleted, false);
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
        lvManzilPage: 21,
        sabaq: { mode: 'one_page', targetJuz: 29, rangeStartPage: 562, rangeEndPage: 581, currentPage: 572, sundayNewSabaq: false },
        sabqiHistory: [565, 566, 567, 568, 569, 570, 571].map((p, idx) => ({
          unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 6 - idx
        })),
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
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'MULAI LANGKAH 1');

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
  assert.strictEqual(h.el('quranPagePicker').value, '21');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Tekan > -> menampilkan Span 2 (Hal. 562 Baris 1 -> Hal. 564 Baris 15), < sekarang aktif, kanan menjadi MANZIL SELESAI, dan lockscreen ikut Span 2
  lockCalls.length = 0;
  h.click('dawnSpanNextBtn');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 562 Baris 1');
  assert.strictEqual(h.el('subStepFinishVal').textContent, 'Hal. 564 Baris 15');
  assert.strictEqual(h.el('dawnSpanPrevBtn').disabled, false);
  assert.strictEqual(h.el('dawnSpanNextBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('dawnStepPassBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'MANZIL SELESAI');
  assert.ok(lockCalls.some((c) => c.txt.includes('Mulai Hal. 562 Baris 1') && c.txt.includes('Selesai Hal. 564 Baris 15')));

  // Klik kotak MULAI pada Span 2 -> harus melompat langsung ke Hal. 562 (bukan terjebak di lastTargetPage = Hal. 21)
  h.click('subStepStartPill');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranPagePicker').value, '562');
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
  assert.strictEqual(h.el('dawnSpanPrevBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('dawnSpanNextBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('dawnStepPassBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'SABQI SELESAI');

  // 3. Mode Pratinjau (pukul 04:40 sebelum mulai, atau 22:05 tidur): < | > tampil di #previewSpanNavRow tanpa tombol SELESAI,
  //    dan menekan MULAI pada pratinjau juga membuka Al-Qur'an di span yang tepat tanpa memutar langkah pratinjau
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1],
    lvPace: 10,
    lvMaghribEnabled: false,
    lvManzilPage: 21,
    sabaq: { mode: 'one_page', targetJuz: 29, rangeStartPage: 562, rangeEndPage: 581, currentPage: 572 },
    sabqiHistory: [565, 566, 567, 568, 569, 570, 571].map((p, idx) => ({
      unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 6 - idx
    })),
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
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABQI');
  h.click('subStepStartPill');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranPagePicker').value, '562');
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
    lvManzilPage: 1,
    primarySubStep: 2,
    sabaq: { mode: 'one_page', targetJuz: 29, rangeStartPage: 562, rangeEndPage: 581, currentPage: 575, sundayNewSabaq: false },
    sabqiHistory: [
      { unitShort: 'Halaman 565', approxPage: 565, mode: 'one_page', sabqiDays: 2 },
      { unitShort: 'Halaman 568', approxPage: 568, mode: 'one_page', sabqiDays: 1 }
    ],
    customRoutines: []
  });
  h.click('primaryActionBtn');
  assert.strictEqual(h.el('primaryInlinePrevBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('primaryInlinePrevBtn').disabled, true);
  assert.strictEqual(h.el('primaryInlineNextBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 565 Baris 1');
  h.click('primaryInlineNextBtn');
  assert.strictEqual(h.el('primaryInlinePrevBtn').disabled, false);
  assert.strictEqual(h.el('primaryInlineNextBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'SELESAIKAN AKTIVITAS HAFALAN');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 568 Baris 1');

  // Manzil Maghrib 2 span (lvManzilPage: 11 dari 24 hal -> sisa 14 hal dipecah 7 Subuh [11-17] & 7 Maghrib [18-21, 562-564]) + klik #rxStartPill
  h.engine.setState({
    completedBlocksToday: ['primary_hifz'],
    lvManzilPage: 11,
    sabaq: { mode: 'one_page', targetJuz: 29, rangeStartPage: 562, rangeEndPage: 581, currentPage: 572, sundayNewSabaq: false },
    sabqiHistory: [565, 566, 567, 568, 569, 570, 571].map((p, idx) => ({
      unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 6 - idx
    }))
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
  assert.strictEqual(h.el('dawnStepPassBtn').textContent, 'MANZIL SELESAI');
  h.click('rxStartPill');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranPagePicker').value, '562');
  // Simulasikan scroll turun pada Hal. 562, kembali ke Beranda, lalu klik #rxStartPill lagi -> scrollTop wajib kembali ke 0
  h.el('quranReaderScroll').scrollTop = 240;
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.click('rxStartPill');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranPagePicker').value, '562');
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
    hvNextJuz: 1,
    sabaq: { mode: 'one_page', currentPage: 9 },
    sabqiHistory: [2, 3, 4, 5, 6, 7, 8].map((p, idx) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 6 - idx })),
    customRoutines: []
  });
  const rxHvPg1 = h.engine.getPrescription(4, 1, h.now());
  assert.strictEqual(rxHvPg1.hvRange.dawnPart.startText, 'Hal. 1 Baris 2');
  assert.strictEqual(rxHvPg1.hvRange.dawnPart.finishText, 'Hal. 1 Baris 5');
  assert.strictEqual(rxHvPg1.hvRange.maghribPart.startText, 'Hal. 1 Baris 6');
  assert.strictEqual(rxHvPg1.hvRange.maghribPart.finishText, 'Hal. 1 Baris 8');

  // 6. Navigasi 3 span (0 -> 1 -> 2 -> 1 -> 0) + ULANGI MANZIL BESOK langsung dari Span 0 + undo kembali ke Span 0
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1, 29],
    lvPace: 10,
    lvMaghribEnabled: false,
    lvManzilPage: 21,
    sabaq: { mode: 'one_page', currentPage: 585 },
    sabqiHistory: [582, 583, 584].map((p, idx) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 2 - idx })),
    conservedPartialSpans: { 563: { page: 563, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' } },
    customRoutines: []
  });
  // Ubah priorJuzList ke [1] dan graduated Hal. 562, 563 (Baris 1-8), 564-565 agar tepat 3 span pada Day 3
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1],
    lvPace: 10,
    lvMaghribEnabled: false,
    lvManzilPage: 21,
    sabaq: { mode: 'one_page', targetJuz: 29, rangeStartPage: 562, rangeEndPage: 581, currentPage: 573 },
    sabqiHistory: [566, 567, 568, 569, 570, 571, 572].map((p, idx) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 6 - idx })),
    conservedPartialSpans: { 563: { page: 563, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' } },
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
      { mode: 'ayah', approxPage: 23, segments: [{ surahNum: 2, startAyah: 150, endAyah: 150 }] },
      { mode: 'quarter_page', approxPage: 23, startLine: 5, endLine: 8, subSlot: 1 },
      { mode: 'one_page', approxPage: 24, unitShort: 'Halaman 24' }
    ],
    { mode: 'one_page', currentPage: 25 }
  );
  assert.strictEqual(mixedSabqiSpans.length, 2);
  assert.strictEqual(mixedSabqiSpans[0].startText, 'Hal. 23 Baris 5');
  assert.strictEqual(mixedSabqiSpans[0].finishText, 'Hal. 23 Baris 9');
  assert.strictEqual(mixedSabqiSpans[1].startText, 'Hal. 24 Baris 1');
  assert.strictEqual(mixedSabqiSpans[1].finishText, 'Hal. 24 Baris 15');

  const containedSabqiSpans = h.ctx.getSabqiSpans(
    [
      { mode: 'quarter_page', approxPage: 23, startLine: 5, endLine: 12 },
      { mode: 'ayah', approxPage: 23, segments: [{ surahNum: 2, startAyah: 150, endAyah: 150 }] }
    ],
    { mode: 'one_page', currentPage: 25 }
  );
  assert.strictEqual(containedSabqiSpans.length, 1);
  assert.strictEqual(containedSabqiSpans[0].startText, 'Hal. 23 Baris 5');
  assert.strictEqual(containedSabqiSpans[0].finishText, 'Hal. 23 Baris 12');
});

test('67. [AUDIT REFACTOR NUMERIC & PURE READS] Zero Regex Fallback, Pure Read/Preview Calls, Eviksi Ayah Lintas-Halaman, Urutan byPage & Gate Reader Parity', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:10:00+07:00' });

  // 1. Domain math ignores unitShort/label text completely (zero regex fallback)
  const fakeLabelHalf = h.ctx.createSabqiRecord({
    mode: 'half_page',
    approxPage: 25,
    startLine: 1,
    endLine: 8,
    subSlot: 0,
    unitShort: 'LABEL_ACAK_Bawah_Baris_99-99_K4'
  });
  assert.deepStrictEqual(h.ctx.getSabqiLineRange(fakeLabelHalf), { startLine: 1, endLine: 8 });
  const fakeBounds = h.ctx.extractSabqiUnitBound(fakeLabelHalf, false);
  assert.strictEqual(fakeBounds.primary, 'Hal. 25 Baris 8');

  const fakeAyah = h.ctx.createSabqiRecord({
    mode: 'ayah',
    approxPage: 559,
    segments: [
      { surahNum: 65, startAyah: 10, endAyah: 12 },
      { surahNum: 66, startAyah: 1, endAyah: 2 }
    ],
    unitShort: 'TEKS_TIDAK_ADA_ANGKA'
  });
  assert.deepStrictEqual(h.ctx.getSabqiItemPageSpan(fakeAyah), { startPage: 559, endPage: 560 });
  assert.deepStrictEqual(h.ctx.getSabqiItemCumRanges(fakeAyah), [{
    startCum: h.ctx.getCumulativeAyahIndex(65, 10),
    endCum: h.ctx.getCumulativeAyahIndex(66, 2)
  }]);

  // 2. Legacy string-only records without numeric coordinates are cleanly rejected (no regex fallback)
  assert.strictEqual(h.ctx.normalizeSabqiRecord({ mode: 'half_page', approxPage: 25, unitShort: 'Halaman 25 Atas (Baris 1–8)' }), null);
  assert.strictEqual(h.ctx.normalizeSabqiRecord({ mode: 'ayah', approxPage: 22, unitShort: 'Al-Baqarah 2:142–145 (4 Ayat)' }), null);
  assert.strictEqual(h.ctx.normalizeConservedPartialSpan({ page: 25, from: null, to: null, label: 'Baris 1–8' }, 25), null);

  // 3. Pure read/preview calls NEVER mutate lvManzilPage, hvNextJuz, hifzPhase, or conservedPartialSpans
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1, 2, 3, 4, 5, 6, 7, 8],
    HighVolumeJuzPerDay: 1,
    hvNextJuz: 1,
    sabaq: { mode: 'one_page', currentPage: 200 },
    sabqiHistory: [],
    conservedPartialSpans: { 170: { page: 170, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' } }
  });
  const snapBeforeReads = JSON.stringify({
    hvNextJuz: h.getState().hvNextJuz,
    lvManzilPage: h.getState().lvManzilPage,
    hifzPhase: h.getState().hifzPhase,
    conserved: h.getState().conservedPartialSpans
  });
  h.engine.getPrescription(4, 1, h.now(), 1);
  h.engine.getSchedule(new Date('2026-11-17T05:00:00+07:00'), 1, true);
  h.ctx.getPartialPageSpan([{ mode: 'one_page', approxPage: 10 }], h.ctx.describeCurrentSabaqUnit({ mode: 'one_page', currentPage: 11 }));
  h.ctx.getUnclampedGraduatedNewPage([], h.ctx.describeCurrentSabaqUnit({ mode: 'one_page', currentPage: 11 }), { mode: 'one_page', currentPage: 11 });
  h.ctx.getGraduatedFullPages([], h.ctx.describeCurrentSabaqUnit({ mode: 'one_page', currentPage: 11 }), { mode: 'one_page', currentPage: 11 });
  h.ctx.getMaxGraduatedNewPage([], h.ctx.describeCurrentSabaqUnit({ mode: 'one_page', currentPage: 11 }), { mode: 'one_page', currentPage: 11 });
  assert.strictEqual(JSON.stringify({
    hvNextJuz: h.getState().hvNextJuz,
    lvManzilPage: h.getState().lvManzilPage,
    hifzPhase: h.getState().hifzPhase,
    conserved: h.getState().conservedPartialSpans
  }), snapBeforeReads);

  // Even when hvNextJuz/lvManzilPage are manually forced to null in memory, pure getPrescription(ahead=1) does NOT corrupt appState
  h.getState().hvNextJuz = null;
  const rxAhead = h.engine.getPrescription(4, 1, h.now(), 1);
  assert.strictEqual(rxAhead.hvRange.firstJuz, 2);
  assert.strictEqual(h.getState().hvNextJuz, null);

  // 4. Cross-page ayah eviction clears earlier conservedPartialSpans on startPage <= p < endPg
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'ayah', surahNum: 66, startAyah: 3, ayahsPerDay: 5, currentPage: 560 },
    sabqiHistory: [],
    conservedPartialSpans: { 559: { page: 559, startLine: 1, endLine: 4, from: null, to: null, label: 'Baris 1–4' } }
  });
  h.ctx.conserveEvictedSabqiSpan(fakeAyah, [], h.getState());
  assert.strictEqual(h.getState().conservedPartialSpans[559], undefined);
  assert.ok(h.getState().conservedPartialSpans[560] && h.getState().conservedPartialSpans[560].to.s === 66 && h.getState().conservedPartialSpans[560].to.a === 2);

  // 5. Out-of-order byPage in computeConservedPartialSpans / syncConservedPartialSpans processes ascending page order
  const outOfOrderHist = [
    h.ctx.createSabqiRecord({ mode: 'ayah', approxPage: 560, segments: [{ surahNum: 66, startAyah: 3, endAyah: 12 }] }),
    fakeAyah
  ];
  h.ctx.syncConservedPartialSpans(outOfOrderHist, { approxPage: 561, isCompleted: false });
  assert.strictEqual(h.getState().conservedPartialSpans[559], undefined);
  assert.strictEqual(h.getState().conservedPartialSpans[560], undefined);

  // 6. multi_page backward jump overlap filtering in getValidSabqiHistory
  const multiOverlap = h.ctx.getValidSabqiHistory(
    [{ mode: 'multi_page', approxPage: 20, endPage: 24 }],
    { mode: 'one_page', currentPage: 22 }
  );
  assert.strictEqual(multiOverlap.length, 0);

  // 7. getActiveQuranHifzTarget presleep_gate parity when Sabqi was left untouched at dawn
  h.setNow('2026-11-16T21:20:00+07:00');
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1],
    manzilDawnPassedToday: true,
    sabqiDawnPassedToday: false,
    sabqiFailedToday: false,
    sabaqFrozen: false,
    sabaq: { mode: 'one_page', currentPage: 25 },
    sabqiHistory: [{ mode: 'one_page', approxPage: 24, sabqiDays: 0 }]
  });
  assert.strictEqual(h.ctx.getDailySabqiStatus(h.getState()).sabqiNotPassed, true);
  assert.strictEqual(h.el('gateActionGroup').classList.contains('hidden'), true);
  assert.strictEqual(h.ctx.getActiveQuranHifzTarget(h.now()).badge, 'Sabaq');
});

test('68. [REGRESI OVERLAP & MERGE HAL 1-2] Skenario Hal. 1-6 (Merge Hal. 1+2 Baris 3-6 Intended, Non-Overlap Hal. 5 Baris 1-8, Mixed/Out-of-Order & Fase 4)', () => {
  const h = createHifzHarness({ fixedNowIso: '2026-11-16T05:10:00+07:00' });

  // 1. Skenario Hal. 1-6:
  // Hal. 1 penuh (1-8), Hal. 2 parsial (3-6), Hal. 3 penuh (1-15), Hal. 4 parsial (1-8),
  // Hal. 5 (1-8, sabqiDays: 3) & Hal. 6 (5-8, sabqiDays: 1) di sabqiHistory, Sabaq di Hal. 6 subSlot 2.
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    phaseDay: 1,
    priorJuzList: [],
    lvPace: 10,
    lvMaghribEnabled: false,
    lvManzilPage: 1,
    sabaq: { mode: 'quarter_page', currentPage: 6, subSlot: 2 },
    sabqiHistory: [
      { mode: 'half_page', approxPage: 5, startLine: 1, endLine: 8, subSlot: 0, sabqiDays: 3 },
      { mode: 'quarter_page', approxPage: 6, startLine: 5, endLine: 8, subSlot: 1, sabqiDays: 1 }
    ],
    conservedPartialSpans: {
      2: { page: 2, startLine: 3, endLine: 6, from: null, to: null, label: 'Baris 3–6' },
      4: { page: 4, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' }
    },
    customRoutines: []
  });

  const rx = h.engine.getPrescription(3, 1, h.now());
  // Manzil: Hal. 1 (1-8) + Hal. 2 (3-6) sengaja digabung karena Hal. 2 adalah 8 baris dengan ayat pertama di Baris 3;
  // Hal. 3 (1-15) + Hal. 4 (1-8) digabung; Hal. 5 (1-8) dan Hal. 6 (5-8) TIDAK boleh muncul di Manzil.
  assert.strictEqual(rx.steps[0].spans.length, 2);
  assert.strictEqual(rx.steps[0].spans[0].startText, 'Hal. 1 Baris 1');
  assert.strictEqual(rx.steps[0].spans[0].finishText, 'Hal. 2 Baris 6');
  assert.strictEqual(rx.steps[0].spans[1].startText, 'Hal. 3 Baris 1');
  assert.strictEqual(rx.steps[0].spans[1].finishText, 'Hal. 4 Baris 8');
  assert.deepStrictEqual(Array.from(rx.manzilSlice.pages), [1, 3]);
  assert.strictEqual(h.ctx.getLVManzilContext().partials.some((ps) => ps.page === 5 || ps.page === 6), false);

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

  // 3. Pengurangan interval Sabqi aktif dari watermark baseConservedMap & pengurutan onPage acak
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    sabaq: { mode: 'quarter_page', currentPage: 25, subSlot: 3 },
    sabqiHistory: [
      { mode: 'quarter_page', approxPage: 25, startLine: 9, endLine: 12, subSlot: 2 },
      { mode: 'quarter_page', approxPage: 25, startLine: 5, endLine: 8, subSlot: 1 }
    ],
    conservedPartialSpans: {
      25: { page: 25, startLine: 1, endLine: 12, from: null, to: null, label: 'Baris 1–12' }
    }
  });
  const p25Split = h.ctx.getAllPartialPageSpans(h.getState().sabqiHistory, h.getState().sabaq);
  assert.strictEqual(p25Split.length, 1);
  assert.strictEqual(p25Split[0].page, 25);
  assert.strictEqual(p25Split[0].label, 'Baris 1–4');

  // 4. Fase 4 (> 7 Juz) dengan sabqiHistory out-of-order + watermark di conservedPartialSpans: tidak boleh bocor ke Manzil Juz 8
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1, 2, 3, 4, 5, 6, 7],
    HighVolumeJuzPerDay: 1,
    hvNextJuz: 8,
    sabaq: { mode: 'one_page', currentPage: 160 },
    sabqiHistory: [
      ...[154, 155, 156, 157, 158, 159].map((p) => ({ unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page' })),
      { mode: 'half_page', approxPage: 145, startLine: 1, endLine: 8, subSlot: 0 }
    ],
    conservedPartialSpans: {
      145: { page: 145, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' }
    }
  });
  const hvCtx145 = h.ctx.getHVContext();
  const hvRoster145 = h.ctx.getHighVolumeMemorizedJuzList(
    hvCtx145.grad, hvCtx145.partial, hvCtx145.priorList, hvCtx145.targetRange, hvCtx145.conservedMap, hvCtx145.sabqiPages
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
        lvManzilPage: 21,
        sabaq: { mode: 'one_page', targetJuz: 29, rangeStartPage: 562, rangeEndPage: 581, currentPage: 572, sundayNewSabaq: true },
        sabqiHistory: [565, 566, 567, 568, 569, 570, 571].map((p, idx) => ({
          unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 6 - idx
        }))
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
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABQI');

  // Buka Pembaca Al-Qur'an lewat bottom navbar (bukan tombol MULAI) -> harus otomatis membuka Span 2 (Hal. 562)!
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranPagePicker').value, '562');
  // Pindah halaman di dalam Span 2 (Hal. 563), kembali ke Home tanpa mengubah span, lalu buka Qur'an lagi -> lanjut Hal. 563
  h.click('quranNextPageBtn');
  assert.strictEqual(h.el('quranPagePicker').value, '563');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranPagePicker').value, '563');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Klik '<' kembali ke Span 1 Manzil (Hal. 21), lalu buka Qur'an via navbar -> harus otomatis kembali ke Hal. 21!
  h.click('previewSpanPrevBtn');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 21 Baris 1');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranPagePicker').value, '21');
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  // Navigasi Preview: Manzil Span 1 -> Span 2 -> SABQI -> SABAQ -> kembali '<' ke Sabqi & Manzil Span 2
  h.click('previewSpanNextBtn');
  h.click('previewSpanNextBtn');
  assert.match(h.el('subStepLabel').textContent, /2\. SABQI.*PRATINJAU 2\/3/);
  assert.strictEqual(h.el('previewSpanPrevBtn').disabled, false);
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABAQ');
  h.click('previewSpanNextBtn');
  assert.match(h.el('subStepLabel').textContent, /3\. SABAQ.*PRATINJAU 3\/3/);
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, '>');
  assert.strictEqual(h.el('previewSpanNextBtn').disabled, true);
  h.click('previewSpanPrevBtn');
  assert.match(h.el('subStepLabel').textContent, /2\. SABQI/);
  h.click('previewSpanPrevBtn');
  assert.strictEqual(h.el('subStepStartVal').textContent, 'Hal. 562 Baris 1');

  // Preview 1-span Manzil tetap menampilkan '<' (disabled) | 'SABQI'
  h.engine.setState({ priorJuzList: [1], lvManzilPage: 1, sabaq: { mode: 'one_page', currentPage: 22 } });
  h.engine.render();
  assert.strictEqual(h.el('previewSpanNavRow').classList.contains('hidden'), false);
  assert.strictEqual(h.el('previewSpanPrevBtn').disabled, true);
  assert.strictEqual(h.el('previewSpanNextBtn').disabled, false);
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABQI');

  // 3. Blok kustom Hifz (daily_dzuhur_hifz): Ulangi Manzil & Sabqi + Manzil Split Subuh/Maghrib + Stepper 2-Bar + Option A ('SELESAI')
  h.engine.resetState({
    schemaVersion: 10,
    completedDate: '2026-11-16',
    priorJuzList: [1],
    lvPace: 20,
    lvMaghribEnabled: true,
    lvManzilPage: 1,
    completedBlocksToday: ['primary_hifz'],
    manzilFailedToday: true,
    sabqiFailedToday: true,
    sabaqFrozen: true,
    sabaq: { mode: 'one_page', targetJuz: 29, rangeStartPage: 562, rangeEndPage: 581, currentPage: 572 },
    sabqiHistory: [
      { unitShort: 'Halaman 565', approxPage: 565, mode: 'one_page', sabqiDays: 2 },
      { unitShort: 'Halaman 568', approxPage: 568, mode: 'one_page', sabqiDays: 1 }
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
  assert.strictEqual(h.el('previewSpanNextBtn').textContent, 'SABQI');

  // Buka Al-Qur'an lewat navbar dari Span 2 Manzil blok Dzuhur -> harus langsung membuka Hal. 11!
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 6; i += 1) await Promise.resolve();
  assert.strictEqual(h.el('quranPagePicker').value, '11');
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
  assert.strictEqual(h.el('primaryInlineNextBtn').textContent, 'SABQI');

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
  assert.strictEqual(h.el('quranPagePicker').value, '565');
  assert.ok(h.el('quranLocationStatus').textContent.includes('Aktif: Sabqi'));
  h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');

  h.click('primaryInlineNextBtn'); // Ke Span 2 Sabqi (Hal. 568)
  assert.strictEqual(h.el('rxStartVal').textContent, 'Hal. 568 Baris 1');
  assert.strictEqual(h.el('primaryInlineNextBtn').classList.contains('hidden'), true);
  assert.strictEqual(h.el('primaryActionBtn').classList.contains('hidden'), false);
  assert.strictEqual(h.el('primaryActionBtn').textContent, 'SELESAI');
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
        lvManzilPage: 1,
        sabaq: { mode: 'half_page', currentPage: 25, subSlot: 1 },
        sabqiHistory: [
          { mode: 'quarter_page', approxPage: 24, startLine: 1, endLine: 4, subSlot: 0, sabqiDays: 2 },
          { mode: 'half_page', approxPage: 25, startLine: 1, endLine: 8, subSlot: 0, sabqiDays: 0 }
        ],
        conservedPartialSpans: {
          23: { page: 23, startLine: 1, endLine: 8, from: null, to: null, label: 'Baris 1–8' }
        }
      }
    }
  });
  hSrc.click('exportScheduleBtn');
  const fullExportObj = JSON.parse(hSrc.getLastExportedText());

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
        sabaq: { mode: 'one_page', currentPage: 10 },
        customRoutines: [
          { id: 'keep_me', title: 'Keep Me', anchor: { type: 'fixed', time: '09:00' }, daysOfWeek: [1], enabled: true }
        ]
      }
    }
  });
  const fi = hImp.el('importScheduleFileInput');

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
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, sabqi: [] } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, hifzPhase: 3 } },
    { schemaVersion: 10, hifzProgress: { sabaq: [] } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', page: 10 } } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page' } } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'wrong_mode', currentPage: 10 } } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: '10' } } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 605 } } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'half_page', currentPage: 10, subSlot: 2 } } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10, subSlot: 1 } } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'ayah', surahNum: 1, startAyah: 10, currentPage: 1 } } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, sabqiHistory: 'not-array' } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, sabqiHistory: Array(8).fill({ mode: 'one_page', approxPage: 2 }) } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, sabqiHistory: [{ mode: 'half_page', approxPage: 5, unitShort: 'Halaman 5 Atas' }] } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, sabqiHistory: [{ mode: 'ayah', approxPage: 5 }] } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, sabqiHistory: [{ mode: 'one_page', approxPage: 9, sabqiDays: 7 }] } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, sabqiHistory: [{ mode: 'one_page', approxPage: 50, sabqiDays: 0 }] } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, conservedPartialSpans: [] } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, conservedPartialSpans: { '1': { page: 1, startLine: 10, endLine: 12, from: null, to: null } } } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, conservedPartialSpans: { '5': { page: 4, startLine: 1, endLine: 8, from: null, to: null } } } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, conservedPartialSpans: { '5': { page: 5, from: { s: 2, a: 10 }, to: { s: 2, a: 5 } } } } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, conservedPartialSpans: { '23': { page: 23, startLine: 1, endLine: 8, from: null, to: null } } } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', targetJuz: 30, rangeStartPage: 582, rangeEndPage: 604, currentPage: 590 }, conservedPartialSpans: { '5': { page: 5, startLine: 1, endLine: 8, from: null, to: null } } } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, priorJuzList: '1,2' } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, priorJuzList: [1, 1] } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, lvPace: 15 } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, lvManzilPage: '5' } },
    { schemaVersion: 10, hifzProgress: { sabaq: { mode: 'one_page', currentPage: 10 }, hvNextJuz: 32 } },
    { schemaVersion: 10, customRoutines: [], prayerSettings: { gpsLocation: { label: 'NoCoords' } } },
    { schemaVersion: 10, customRoutines: [], prayerSettings: { manualPrayerTimes: { subuh: '25:99' } } },
    { schemaVersion: 10, routineProfiles: { profile_99: { customRoutines: [] } } },
    { schemaVersion: 10, customRoutines: [{ id: 'a', title: 'A', anchor: { type: 'fixed', time: '24:00' } }] },
    { schemaVersion: 10, customRoutines: [{ id: 'a', title: 'A', anchor: { type: 'fixed', time: '09:00' }, windowMins: 20, durationMins: 30 }] },
    { schemaVersion: 10, customRoutines: [{ id: 'a', title: 'A', anchor: { type: 'fixed', time: '09:00' }, daysOfWeek: [1, 1] }] }
  ];

  for (const bad of malformedBundles) {
    fi.files = [{ _text: JSON.stringify(bad) }];
    fi.dispatchEvent({ type: 'change', target: fi });
    assert.ok(
      hImp.el('drawerFeedback').textContent.startsWith('UPLOAD GAGAL:'),
      `Struktur salah seharusnya ditolak: ${JSON.stringify(bad)}`
    );
    assert.strictEqual(hImp.getState().sabaq.currentPage, 10);
    assert.strictEqual(hImp.getState().customRoutines[0].id, 'keep_me');
  }

  // Impor parsial tanpa flag opsional tidak membocorkan flag lama (sabaqFrozen, lvPace, dll.)
  fi.files = [{
    _text: JSON.stringify({
      schemaVersion: 10,
      activeRoutineProfileId: 'profile_2',
      customRoutines: [],
      hifzProgress: {
        phaseDay: 1,
        sabaq: { mode: 'one_page', currentPage: 15 }
      }
    })
  }];
  fi.dispatchEvent({ type: 'change', target: fi });
  assert.strictEqual(hImp.el('drawerFeedback').textContent, 'JADWAL DIUPLOAD & TERVALIDASI');
  assert.strictEqual(hImp.getState().activeRoutineProfileId, 'profile_2');
  assert.strictEqual(hImp.getState().sabaq.currentPage, 15);
  assert.strictEqual(hImp.getState().sabaqFrozen, false);
  assert.strictEqual(hImp.getState().sabaqManualFrozen, false);
  assert.strictEqual(hImp.getState().lvMaghribEnabled, false);
  assert.strictEqual(hImp.getState().lvPace, 10);
  assert.strictEqual(hImp.getState().HighVolumeJuzPerDay, 1);

  // Impor bundel penuh hasil ekspor mengembalikan seluruh progres Hifz
  fi.files = [{ _text: JSON.stringify(fullExportObj) }];
  fi.dispatchEvent({ type: 'change', target: fi });
  assert.strictEqual(hImp.el('drawerFeedback').textContent, 'JADWAL DIUPLOAD & TERVALIDASI');
  assert.strictEqual(hImp.getState().sabaq.mode, 'half_page');
  assert.strictEqual(hImp.getState().sabaq.currentPage, 25);
  assert.strictEqual(hImp.getState().sabaq.subSlot, 1);
  assert.strictEqual(hImp.getState().sabqiHistory.length, 2);
  assert.strictEqual(hImp.getState().conservedPartialSpans[23].label, 'Baris 1–8');
  assert.deepStrictEqual(Array.from(hImp.getState().priorJuzList), [1]);

  // B. Reload setelah memilih Span 2 via Beranda & membaca halaman dalam Span 2 harus tetap melanjutkan lastTargetPage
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
        lvManzilPage: 21,
        sabaq: { mode: 'one_page', targetJuz: 29, rangeStartPage: 562, rangeEndPage: 581, currentPage: 572 },
        sabqiHistory: [565, 566, 567, 568, 569, 570, 571].map((p, idx) => ({
          unitShort: `Halaman ${p}`, approxPage: p, mode: 'one_page', sabqiDays: 6 - idx
        }))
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
  assert.strictEqual(hRel.el('quranPagePicker').value, '562');
  hRel.click('quranNextPageBtn');
  assert.strictEqual(hRel.el('quranPagePicker').value, '563');
  hRel = hRel.reload();
  hRel.ctx.setMushafLineMapFromPagesForTest(JSON.parse(mushafJson).pages);
  hRel.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'quran');
  for (let i = 0; i < 12; i += 1) await Promise.resolve();
  assert.strictEqual(hRel.el('quranPagePicker').value, '563');

  // C. Pergantian bolak-balik mode customView (repeat_manzil <-> repeat_both) selalu mereset part & span ke awal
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
        lvManzilPage: 22,
        manzilFailedToday: true,
        sabqiDawnPassedToday: true,
        sabaqFrozen: true,
        sabaq: { mode: 'one_page', currentPage: 5 },
        sabqiHistory: [{ unitShort: 'Halaman 4', approxPage: 4, mode: 'one_page', sabqiDays: 0 }],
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
  assert.strictEqual(hChv.el('primaryInlineNextBtn').textContent, 'SABQI');
  hChv.click('primaryInlineNextBtn');
  assert.strictEqual(hChv.el('prescriptionKicker').textContent, '2. ULANGI SABQI');
  hChv.engine.setState({ sabqiFailedToday: false, sabqiDawnPassedToday: true });
  hChv.engine.render();
  assert.strictEqual(hChv.el('prescriptionKicker').textContent, 'ULANGI MANZIL');
  assert.strictEqual(hChv.el('rxStartVal').textContent, 'Hal. 22 Baris 1');
  assert.strictEqual(hChv.el('primaryInlineNextBtn').textContent, '>');
});

test('65. (masukkan test sebelum test ini, test ini terlama) Fuzzer properti multi-hari (50.000 langkah acak x 12 invarian = 600.000 cek + targetJuz + custom range + priorJuz + CRUD + reload)', () => {
  let seed = 0x5EED2026;
  const rand = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; };
  const randInt = (lo, hi) => lo + Math.floor(rand() * (hi - lo + 1));

  let h = createHifzHarness({ fixedNowIso: '2026-11-16T05:00:00+07:00' });
  const profs = ['profile_1', 'profile_2', 'profile_3'];
  const modes = ['quarter_page', 'half_page', 'one_page', 'multi_page', 'ayah'];
  const pSrcs = ['manual', 'gps'];
  const priors = [[], [30], [29, 30], [1, 2, 3, 4, 5, 6, 7, 8]];

  for (let step = 0; step < 50000; step += 1) {
    const r = rand();
    if (r < 0.22) h.advanceMs(randInt(15, 180) * 60 * 1000);
    else if (r < 0.44) {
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
        if (rand() < 0.7 || h.el('gateFailBtn').classList.contains('hidden')) h.click('gatePassBtn');
        else h.click('gateFailBtn');
      } else if (h.engine.getSelection(h.now()).block.id === 'presleep_gate'
          && !h.el('primaryActionBtn').classList.contains('hidden')
          && !h.el('primaryActionBtn').disabled) {
        h.click('primaryActionBtn');
      }
    } else if (r < 0.66) {
      if (!h.el('undoBtn').classList.contains('hidden')) h.click('undoBtn');
    } else if (r < 0.86) {
      const sub = rand();
      if (sub < 0.16) {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
        h.setInput('selRoutineProfile', profs[randInt(0, 2)]);
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      } else if (sub < 0.32) {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
        if ((rand() < 0.5) !== h.getState().sabaqFrozen) h.click('sabaqFreezeToggleBtn');
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      } else if (sub < 0.48) {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
        if (rand() < 0.7) {
          h.setInput('selSabaqTargetJuz', String([0, 1, 10, 30][randInt(0, 3)]));
        } else {
          const rs = randInt(1, 580);
          const re = randInt(rs, Math.min(604, rs + 25));
          h.setInput('inpSabaqRangeStart', String(rs));
          h.setInput('inpSabaqRangeEnd', String(re));
        }
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      } else if (sub < 0.62) {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
        h.click('priorJuzClearAllBtn');
        for (const j of priors[randInt(0, priors.length - 1)]) h.click(`priorJuzCheckbox_${j}`);
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      } else if (sub < 0.78) {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'hifz');
        h.setInput('selSabaqMode', modes[randInt(0, 4)]);
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      } else if (sub < 0.90) {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'prayer');
        h.setInput('selPrayerSource', pSrcs[randInt(0, 1)]);
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'home');
      } else {
        h.clickSelector('.nav-pill-btn', (b) => b.dataset.navView === 'schedule');
        if (h.getState().customRoutines.length < 4) {
          h.click('openUnifiedBlockEditorBtn');
          h.setInput('inpUnifiedTitle', `Fuzz ${step}`);
          h.setInput('inpUnifiedFixedTime', `${String(randInt(7, 20)).padStart(2, '0')}:00`);
          h.setInput('inpUnifiedWindowMins', String(randInt(15, 60)));
          h.setInput('inpUnifiedTimerMins', '15');
          h.click('saveUnifiedBlockBtn');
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
    if (step > 0 && step % 1000 === 0) h = h.reload();

    const st = h.getState();
    assert.strictEqual(st.schemaVersion, 10);
    assert.ok(st.hifzPhase === 3 || st.hifzPhase === 4);
    assert.ok(Number.isInteger(st.phaseDay) && st.phaseDay >= 1);
    assert.ok(st.primarySubStep >= 0 && st.primarySubStep <= 2);
    assert.ok(st.sabqiHistory.length <= 7);
    assert.ok(st.undoStack.length <= 30);
    assert.ok(st.sabaq.rangeStartPage >= 1 && st.sabaq.rangeEndPage <= 604 && st.sabaq.rangeStartPage <= st.sabaq.rangeEndPage);
    assert.ok(st.sabaq.currentPage >= st.sabaq.rangeStartPage && st.sabaq.currentPage <= st.sabaq.rangeEndPage);
    assert.ok(st.sabaq.surahNum >= 1 && st.sabaq.surahNum <= 114 && st.sabaq.startAyah >= 1 && st.sabaq.startAyah <= h.ctx.getSurahByNumber(st.sabaq.surahNum).ayahs);

    const sel = h.engine.getSelection(h.now());
    assert.ok(sel && sel.block && Number.isFinite(sel.targetSecs) && sel.targetSecs >= 0);
  }
});

// ===========================================================================
// RUNNER
// ===========================================================================

(async () => {
  let passed = 0;
  let failed = 0;
  for (const t of tests) {
    try {
      await t.fn();
      passed += 1;
      console.log(`PASS  ${t.name}`);
    } catch (err) {
      failed += 1;
      console.error(`FAIL  ${t.name}`);
      console.error(err && err.stack ? err.stack : err);
    }
  }
  console.log(`\nRingkasan Pengujian Terpadu Rutinitas: ${passed}/${tests.length} LULUS, ${failed} GAGAL.`);
  process.exit(failed > 0 ? 1 : 0);
})();