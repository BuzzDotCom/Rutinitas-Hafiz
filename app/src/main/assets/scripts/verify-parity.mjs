#!/usr/bin/env node
import fs from 'node:fs';

const origPath = process.argv[2] || 'Rutinitas.html';
const distPath = process.argv[3] || 'dist/Rutinitas.html';

const origHtml = fs.readFileSync(origPath, 'utf8').replace(/\r\n/g, '\n');
const distHtml = fs.readFileSync(distPath, 'utf8').replace(/\r\n/g, '\n');

const normOutsideScript = (html) => html
  .replace(/<script>[\s\S]*?<\/script>/, '<SCRIPT>')
  .replace(/[ \t]+\n/g, '\n')
  .replace(/\n{2,}/g, '\n')
  .trim();

console.log('HTML + CSS bodies identical:', normOutsideScript(origHtml) === normOutsideScript(distHtml));

function extractStmts(html) {
  const code = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const stmts = [];
  let depth = 0, paren = 0, brack = 0, start = 0, state = 'code';
  const tplStack = [];

  function peek(pos) {
    let j = pos;
    while (j < code.length) {
      if (/\s/.test(code[j])) { j += 1; continue; }
      if (code[j] === '/' && code[j + 1] === '/') { while (j < code.length && code[j] !== '\n') j += 1; continue; }
      if (code[j] === '/' && code[j + 1] === '*') { j += 2; while (j < code.length && !(code[j] === '*' && code[j + 1] === '/')) j += 1; j += 2; continue; }
      break;
    }
    return code.slice(j, j + 20);
  }

  for (let i = 0; i < code.length; i += 1) {
    const ch = code[i], nxt = code[i + 1] || '';
    if (state === 'sl') { if (ch === '\n') state = 'code'; continue; }
    if (state === 'ml') { if (ch === '*' && nxt === '/') { state = 'code'; i += 1; } continue; }
    if (state === 'sq' || state === 'dq') { const q = state === 'sq' ? "'" : '"'; if (ch === '\\') { i += 1; continue; } if (ch === q) state = 'code'; continue; }
    if (state === 'regex') { if (ch === '\\') { i += 1; continue; } if (ch === '[') { state = 'regex_cc'; continue; } if (ch === '/') state = 'code'; continue; }
    if (state === 'regex_cc') { if (ch === '\\') { i += 1; continue; } if (ch === ']') state = 'regex'; continue; }
    if (state === 'tpl') {
      if (ch === '\\') { i += 1; continue; }
      if (ch === '$' && nxt === '{') { tplStack.push({ depth }); state = 'code'; depth += 1; i += 1; continue; }
      if (ch === '`') state = 'code';
      continue;
    }
    if (ch === '/' && nxt === '/') { state = 'sl'; i += 1; continue; }
    if (ch === '/' && nxt === '*') { state = 'ml'; i += 1; continue; }
    if (ch === "'") { state = 'sq'; continue; }
    if (ch === '"') { state = 'dq'; continue; }
    if (ch === '`') { state = 'tpl'; continue; }
    if (ch === '/') {
      const slice = code.slice(Math.max(0, i - 30), i).trimEnd();
      const lastCh = slice[slice.length - 1] || '';
      const lastWord = (slice.match(/([A-Za-z0-9_$]+)$/) || [])[1] || '';
      if (!lastCh || '([{:;,=!?&|+-*%^<>~'.includes(lastCh) || new Set(['return','case','throw','else','typeof','void','delete','await','in','of','new','yield']).has(lastWord)) {
        state = 'regex'; continue;
      }
    }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      if (tplStack.length > 0 && depth - 1 === tplStack[tplStack.length - 1].depth) { depth -= 1; tplStack.pop(); state = 'tpl'; continue; }
      depth -= 1;
      if (depth === 0 && paren === 0 && brack === 0) {
        if (!/^(?:else\b|catch\b|finally\b|;|[),.\[?:]|&&|\|\||\?\?)/.test(peek(i + 1))) { stmts.push(code.slice(start, i + 1)); start = i + 1; }
      }
    } else if (ch === '(') paren += 1;
    else if (ch === ')') paren -= 1;
    else if (ch === '[') brack += 1;
    else if (ch === ']') brack -= 1;
    else if (ch === ';' && depth === 0 && paren === 0 && brack === 0) { stmts.push(code.slice(start, i + 1)); start = i + 1; }
  }
  if (code.slice(start).trim()) stmts.push(code.slice(start));

  return stmts.map((s) => {
    let b = s;
    while (true) {
      const t = b.trimStart();
      if (t.startsWith('//')) { const nl = t.indexOf('\n'); b = nl >= 0 ? t.slice(nl + 1) : ''; continue; }
      if (t.startsWith('/*')) { const end = t.indexOf('*/'); b = end >= 0 ? t.slice(end + 2) : ''; continue; }
      return t.trim();
    }
  }).filter(Boolean);
}

const norm = (s) => s.split('\n').map((l) => l.trim()).filter(Boolean).join('\n');
const origStmts = extractStmts(origHtml).map(norm);
const distStmts = extractStmts(distHtml).map(norm);
const distSet = new Set(distStmts);

const exactMatches = origStmts.filter((s) => distSet.has(s));
const changed = origStmts.filter((s) => !distSet.has(s));

console.log(`JS statements identical byte-for-byte: ${exactMatches.length}/${origStmts.length}`);
console.log(`Statements modified for ESM hooks/setters (${changed.length}):`);
for (const c of changed) {
  console.log('  -', c.split('\n')[0].slice(0, 90));
}