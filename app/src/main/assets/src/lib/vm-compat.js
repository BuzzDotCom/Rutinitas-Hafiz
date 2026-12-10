export const _vmObjProto = Object.getPrototypeOf({});

export const _vmArrProto = Object.getPrototypeOf([]);

export let _hostObjProto = null;

export let _hostArrProto = null;

export function _initHostProtos() {
  if (!_hostObjProto) {
    if (Object.prototype !== _vmObjProto) _hostObjProto = Object.prototype;
    else {
      const gProto = Object.getPrototypeOf(globalThis);
      if (gProto && gProto !== _vmObjProto) _hostObjProto = gProto;
      else {
        const probes = [
          globalThis.localStorage && Object.getPrototypeOf(globalThis.localStorage),
          globalThis.document && Object.getPrototypeOf(globalThis.document),
          globalThis.window && Object.getPrototypeOf(globalThis.window)
        ];
        for (const p of probes) {
          if (p && p !== _vmObjProto) {
            let root = p;
            while (Object.getPrototypeOf(root) !== null) root = Object.getPrototypeOf(root);
            if (root && root !== _vmObjProto) { _hostObjProto = root; break; }
          }
        }
      }
    }
  }
  if (!_hostArrProto) {
    if (Array.prototype !== _vmArrProto) _hostArrProto = Array.prototype;
    else if (_hostObjProto === _vmObjProto) _hostArrProto = _vmArrProto;
  }
}

export function _captureHostProtos(sample, seen = new WeakSet()) {
  _initHostProtos();
  if ((_hostObjProto && _hostArrProto) || !sample || typeof sample !== 'object' || seen.has(sample)) return;
  seen.add(sample);
  if (Array.isArray(sample)) {
    const ap = Object.getPrototypeOf(sample);
    if (ap && ap !== _vmArrProto) _hostArrProto = ap;
    for (let i = 0; i < sample.length; i += 1) _captureHostProtos(sample[i], seen);
  } else {
    const op = Object.getPrototypeOf(sample);
    if (op && op !== _vmObjProto) _hostObjProto = op;
    for (const k of Object.keys(sample)) _captureHostProtos(sample[k], seen);
  }
}

export function _alignProtos(val, seen = new WeakSet()) {
  _initHostProtos();
  if ((!_hostObjProto && !_hostArrProto) || !val || typeof val !== 'object' || seen.has(val)) return val;
  if (_hostObjProto === _vmObjProto && _hostArrProto === _vmArrProto) return val;
  seen.add(val);
  if (Array.isArray(val)) {
    if (_hostArrProto && Object.getPrototypeOf(val) === _vmArrProto) Object.setPrototypeOf(val, _hostArrProto);
    for (let i = 0; i < val.length; i += 1) _alignProtos(val[i], seen);
  } else {
    const proto = Object.getPrototypeOf(val);
    if (_hostObjProto && (proto === _vmObjProto || proto === null)) Object.setPrototypeOf(val, _hostObjProto);
    for (const k of Object.keys(val)) _alignProtos(val[k], seen);
  }
  return val;
}
