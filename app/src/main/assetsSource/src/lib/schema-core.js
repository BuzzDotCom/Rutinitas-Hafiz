export function hasFiniteNumber(v) {
  if (v === null || v === undefined || typeof v === 'boolean') return false;
  if (typeof v === 'string' && !v.trim()) return false;
  return Number.isFinite(Number(v));
}

export function isPlainObject(v) {
  return Boolean(v && typeof v === 'object' && !Array.isArray(v));
}

function resolveSchemaProp(specVal, ctx) {
  return typeof specVal === 'function' ? specVal(ctx.parent || {}, ctx.rawParent || {}, ctx) : specVal;
}

function resolveSchemaDefault(schema, ctx) {
  if (typeof schema.default === 'function') {
    return schema.default(ctx.parent || {}, ctx.rawParent || {}, ctx);
  }
  if (schema.default !== undefined) {
    return Array.isArray(schema.default)
      ? schema.default.slice()
      : (isPlainObject(schema.default) ? { ...schema.default } : schema.default);
  }
  return undefined;
}

export function createDefaultFromSchema(schema, ctx = {}) {
  if (!schema || typeof schema !== 'object') return undefined;
  if (typeof schema.default === 'function') return schema.default(ctx.parent || {}, ctx.rawParent || {}, ctx);
  if (schema.default !== undefined && schema.type !== 'object') {
    return Array.isArray(schema.default)
      ? schema.default.slice()
      : (isPlainObject(schema.default) ? { ...schema.default } : schema.default);
  }
  switch (schema.type) {
    case 'literal':
      return schema.value;
    case 'nullable':
      return null;
    case 'array':
      return [];
    case 'record': {
      const out = {};
      if (Array.isArray(schema.keys)) {
        schema.keys.forEach((k) => {
          out[k] = createDefaultFromSchema(schema.valueSchema, { ...ctx, key: k, parent: out, rawParent: {} });
        });
      }
      return out;
    }
    case 'union': {
      const defVar = schema.defaultVariant ? schema.variants[schema.defaultVariant] : null;
      return defVar ? createDefaultFromSchema(defVar, ctx) : null;
    }
    case 'object': {
      const obj = {};
      Object.entries(schema.fields).forEach(([k, fSchema]) => {
        const nextCtx = { ...ctx, parent: obj, rawParent: {} };
        obj[k] = fSchema.derive
          ? fSchema.derive(obj, {}, nextCtx)
          : createDefaultFromSchema(fSchema, nextCtx);
      });
      if (typeof schema.postNormalize === 'function') {
        const res = schema.postNormalize(obj, {}, ctx);
        if (res !== undefined) return res;
      }
      return obj;
    }
    default:
      return resolveSchemaDefault(schema, ctx);
  }
}

export function normalizeFromSchema(schema, raw, ctx = {}) {
  if (!schema || typeof schema !== 'object') return raw;
  if (typeof schema.customNormalize === 'function') {
    return schema.customNormalize(raw, ctx);
  }
  switch (schema.type) {
    case 'literal':
      return schema.value;
    case 'boolean':
      if (typeof schema.coerce === 'function') return schema.coerce(raw, ctx);
      if (schema.strictBooleanFallback) return typeof raw === 'boolean' ? raw : resolveSchemaDefault(schema, ctx);
      return raw === undefined ? resolveSchemaDefault(schema, ctx) : Boolean(raw);
    case 'string': {
      if (typeof raw !== 'string') return resolveSchemaDefault(schema, ctx);
      const s = schema.trim ? raw.trim() : raw;
      if (schema.nonEmpty && !s.trim()) return resolveSchemaDefault(schema, ctx);
      if (schema.pattern && !schema.pattern.test(s)) return resolveSchemaDefault(schema, ctx);
      return s;
    }
    case 'int':
    case 'float': {
      if (!hasFiniteNumber(raw)) return resolveSchemaDefault(schema, ctx);
      let n = Number(raw);
      if (schema.fallbackIfNonPositive && n <= 0) return resolveSchemaDefault(schema, ctx);
      if (schema.type === 'int') n = Math.round(n);
      if (schema.fallbackIfZero && n === 0) return resolveSchemaDefault(schema, ctx);
      const lo = resolveSchemaProp(schema.min, ctx);
      const hi = resolveSchemaProp(schema.max, ctx);
      if (lo !== undefined && n < lo) n = lo;
      if (hi !== undefined && n > hi) n = hi;
      if (Array.isArray(schema.enum) && !schema.enum.includes(n)) return resolveSchemaDefault(schema, ctx);
      return n;
    }
    case 'enum': {
      let v = raw;
      if (schema.legacyMap && Object.prototype.hasOwnProperty.call(schema.legacyMap, v)) {
        v = schema.legacyMap[v];
      }
      return schema.values.includes(v) ? v : resolveSchemaDefault(schema, ctx);
    }
    case 'nullable': {
      if (raw === null || raw === undefined) return null;
      return normalizeFromSchema(schema.inner, raw, ctx);
    }
    case 'array': {
      if (!Array.isArray(raw)) return resolveSchemaDefault(schema, ctx);
      let arr = raw
        .map((item) => normalizeFromSchema(schema.itemSchema, item, ctx))
        .filter((item) => (!schema.filterInvalidInNormalize || (item !== null && item !== undefined)));
      if (typeof schema.postNormalize === 'function') {
        const res = schema.postNormalize(arr, raw, ctx);
        if (res !== undefined) arr = res;
      }
      if (schema.maxSlice && arr.length > schema.maxSlice) {
        arr = arr.slice(-schema.maxSlice);
      }
      return arr;
    }
    case 'record': {
      const src = isPlainObject(raw) ? raw : {};
      const out = {};
      const keys = Array.isArray(schema.keys) ? schema.keys : Object.keys(src);
      keys.forEach((k) => {
        const normVal = normalizeFromSchema(schema.valueSchema, src[k], { ...ctx, key: k, parent: out, rawParent: src });
        if (normVal !== undefined) out[k] = normVal;
      });
      if (typeof schema.postNormalize === 'function') {
        const res = schema.postNormalize(out, src, ctx);
        if (res !== undefined) return res;
      }
      return out;
    }
    case 'union': {
      if (!isPlainObject(raw) && schema.nullOnInvalid) return null;
      const src = isPlainObject(raw) ? raw : {};
      const tag = src[schema.discriminator];
      const variant = (typeof tag === 'string' && schema.variants[tag])
        ? schema.variants[tag]
        : (schema.defaultVariant ? schema.variants[schema.defaultVariant] : null);
      if (!variant) return null;
      return normalizeFromSchema(variant, src, ctx);
    }
    case 'object': {
      const src = isPlainObject(raw) ? raw : {};
      const obj = {};
      Object.entries(schema.fields).forEach(([k, fSchema]) => {
        const nextCtx = { ...ctx, parent: obj, rawParent: src };
        obj[k] = fSchema.derive
          ? fSchema.derive(obj, src, nextCtx)
          : normalizeFromSchema(fSchema, src[k], nextCtx);
      });
      if (typeof schema.postNormalize === 'function') {
        const res = schema.postNormalize(obj, src, ctx);
        if (res !== undefined) return res;
      }
      return obj;
    }
    default:
      return raw;
  }
}

export function validateFromSchema(schema, val, path, errors, ctx = {}) {
  if (!schema || typeof schema !== 'object') return;
  const label = path || 'root';
  const isEn = Boolean(ctx && ctx.lang === 'en');
  switch (schema.type) {
    case 'literal':
      if (val !== schema.value) {
        errors.push(isEn
          ? `${label}: must be ${JSON.stringify(schema.value)}.`
          : `${label}: harus bernilai ${JSON.stringify(schema.value)}.`);
      }
      return;
    case 'boolean':
      if (typeof val !== 'boolean') {
        errors.push(isEn ? `${label}: must be a boolean.` : `${label}: harus bertipe boolean.`);
      }
      return;
    case 'string':
      if (typeof val !== 'string') {
        errors.push(isEn ? `${label}: must be a string.` : `${label}: harus bertipe string.`);
      } else if (schema.nonEmpty && !val.trim()) {
        errors.push(isEn ? `${label}: string must not be empty.` : `${label}: string tidak boleh kosong.`);
      } else if (schema.pattern && !schema.pattern.test(val)) {
        errors.push(isEn
          ? `${label}: ${schema.patternMsgEn || 'invalid string format.'}`
          : `${label}: ${schema.patternMsg || 'format string tidak valid.'}`);
      }
      return;
    case 'int':
    case 'float': {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        errors.push(isEn ? `${label}: must be a valid number.` : `${label}: harus berupa angka yang valid.`);
        return;
      }
      if (schema.type === 'int' && !Number.isInteger(val)) {
        errors.push(isEn ? `${label}: must be an integer.` : `${label}: harus berupa bilangan bulat.`);
        return;
      }
      const lo = resolveSchemaProp(schema.min, ctx);
      const hi = resolveSchemaProp(schema.max, ctx);
      if ((lo !== undefined && val < lo) || (hi !== undefined && val > hi)) {
        errors.push(isEn ? `${label}: must be within ${lo}..${hi}.` : `${label}: harus berada pada rentang ${lo}..${hi}.`);
        return;
      }
      if (Array.isArray(schema.enum) && !schema.enum.includes(val)) {
        errors.push(isEn
          ? `${label}: must be ${schema.enum.join(' or ')}.`
          : `${label}: harus bernilai ${schema.enum.join(' atau ')}.`);
      }
      return;
    }
    case 'enum': {
      const allowed = Array.isArray(schema.acceptedAliases)
        ? [...schema.values, ...schema.acceptedAliases]
        : schema.values;
      if (!allowed.includes(val)) {
        errors.push(isEn ? `${label}: invalid value.` : `${label}: nilai tidak valid.`);
      }
      return;
    }
    case 'nullable':
      if (val === null) return;
      validateFromSchema(schema.inner, val, path, errors, ctx);
      return;
    case 'array': {
      if (!Array.isArray(val)) {
        errors.push(isEn ? `${label}: must be an array.` : `${label}: harus berupa array.`);
        return;
      }
      if (schema.minLength !== undefined && val.length < schema.minLength) {
        errors.push(isEn
          ? `${label}: must have at least ${schema.minLength} item(s).`
          : `${label}: minimal harus memiliki ${schema.minLength} elemen.`);
      }
      if (schema.maxLength !== undefined && val.length > schema.maxLength) {
        errors.push(isEn
          ? `${label}: may have at most ${schema.maxLength} item(s).`
          : `${label}: maksimal boleh memiliki ${schema.maxLength} elemen.`);
      }
      val.forEach((item, idx) => {
        validateFromSchema(schema.itemSchema, item, `${label}[${idx}]`, errors, ctx);
      });
      if (schema.unique && new Set(val).size !== val.length) {
        errors.push(isEn ? `${label}: items must not be duplicated.` : `${label}: elemen tidak boleh duplikat.`);
      }
      if (typeof schema.uniqueBy === 'function') {
        const seen = new Set();
        val.forEach((item) => {
          const key = schema.uniqueBy(item);
          if (key === undefined || key === null) return;
          if (seen.has(key)) {
            errors.push(isEn
              ? `${label} (${key}): duplicate ${schema.uniqueByLabelEn || 'id'}.`
              : `${label} (${key}): duplikasi ${schema.uniqueByLabel || 'id'}.`);
          } else {
            seen.add(key);
          }
        });
      }
      if (typeof schema.validate === 'function') {
        schema.validate(val, label, errors, ctx);
      }
      return;
    }
    case 'record': {
      if (!isPlainObject(val)) {
        errors.push(isEn ? `${label}: must be an object.` : `${label}: harus berupa objek.`);
        return;
      }
      const keys = Object.keys(val);
      if (schema.nonEmpty && keys.length === 0) {
        errors.push(isEn ? `${label}: must be a non-empty object.` : `${label}: harus berupa objek tidak kosong.`);
        return;
      }
      const allowed = Array.isArray(schema.allowedKeys) ? schema.allowedKeys : schema.keys;
      if (Array.isArray(allowed)) {
        keys.forEach((k) => {
          if (!allowed.includes(k)) {
            errors.push(isEn ? `${label}.${k}: unknown key.` : `${label}.${k}: kunci tidak dikenal.`);
          }
        });
      }
      keys.forEach((k) => {
        if (!Array.isArray(allowed) || allowed.includes(k)) {
          validateFromSchema(schema.valueSchema, val[k], `${label}.${k}`, errors, { ...ctx, key: k, parent: val, rawParent: val });
        }
      });
      if (typeof schema.validate === 'function') {
        schema.validate(val, label, errors, ctx);
      }
      return;
    }
    case 'union': {
      if (!isPlainObject(val)) {
        errors.push(isEn ? `${label}: must be an object.` : `${label}: harus berupa objek.`);
        return;
      }
      const tag = val[schema.discriminator];
      const variant = (typeof tag === 'string' && schema.variants[tag]) ? schema.variants[tag] : null;
      if (!variant) {
        errors.push(isEn
          ? `${label}.${schema.discriminator}: invalid value.`
          : `${label}.${schema.discriminator}: nilai tidak valid.`);
        return;
      }
      validateFromSchema(variant, val, path, errors, ctx);
      return;
    }
    case 'object': {
      if (!isPlainObject(val)) {
        errors.push(isEn ? `${label}: must be an object.` : `${label}: harus berupa objek.`);
        return;
      }
      const keys = Object.keys(val);
      if (schema.nonEmpty && keys.length === 0) {
        errors.push(isEn ? `${label}: must be a non-empty object.` : `${label}: harus berupa objek tidak kosong.`);
        return;
      }
      if (schema.unknownKeys === 'reject') {
        keys.forEach((k) => {
          if (!Object.prototype.hasOwnProperty.call(schema.fields, k)) {
            errors.push(isEn ? `${label}: unknown key (${k}).` : `${label}: kunci tidak dikenal (${k}).`);
          }
        });
      }
      const reqList = Array.isArray(schema.required) ? schema.required : [];
      Object.entries(schema.fields).forEach(([k, fSchema]) => {
        const fPath = path ? `${path}.${k}` : k;
        const isReq = fSchema.required === true || reqList.includes(k);
        if (val[k] === undefined) {
          if (isReq) errors.push(isEn ? `${fPath}: is required.` : `${fPath}: wajib diisi.`);
        } else {
          validateFromSchema(fSchema, val[k], fPath, errors, { ...ctx, parent: val, rawParent: val });
        }
      });
      if (typeof schema.validate === 'function') {
        schema.validate(val, label, errors, ctx);
      }
      return;
    }
    default:
      return;
  }
}
