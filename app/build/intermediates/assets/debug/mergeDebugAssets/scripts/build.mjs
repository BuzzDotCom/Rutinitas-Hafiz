#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const args = process.argv.slice(2);
const outFlagIdx = args.indexOf('--out');
const outPath = outFlagIdx >= 0 && args[outFlagIdx + 1]
  ? path.resolve(process.cwd(), args[outFlagIdx + 1])
  : path.join(__dirname, 'dist', 'Rutinitas.html');

const srcDir = path.join(__dirname, 'src');
const indexHtmlPath = path.join(srcDir, 'index.html');

function parseStaticImports(source, filePath) {
  const normalized = source.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  const imports = [];
  const keptLines = [];
  let inBlockComment = false;

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (inBlockComment) {
      keptLines.push(line);
      if (trimmed.includes('*/')) inBlockComment = false;
      i += 1;
      continue;
    }
    if (trimmed.startsWith('/*') && !trimmed.includes('*/')) {
      inBlockComment = true;
      keptLines.push(line);
      i += 1;
      continue;
    }

    if (!trimmed.startsWith('//') && /^import\b/.test(trimmed)) {
      let stmt = line;
      while (!/(?:from\s*|^import\s*)['"][^'"]+['"]\s*;?\s*$/.test(stmt.trim())) {
        i += 1;
        if (i >= lines.length) break;
        stmt += '\n' + lines[i];
      }
      const match = stmt.match(/(?:from\s*|^import\s*)['"]([^'"]+)['"]\s*;?\s*$/);
      if (!match) throw new Error(`Unsupported import statement in ${filePath}:\n${stmt}`);
      imports.push(match[1]);
      i += 1;
      continue;
    }

    if (!trimmed.startsWith('//') && /^export\s*\{/.test(trimmed)) {
      let stmt = line;
      while (!stmt.includes('}')) {
        i += 1;
        if (i >= lines.length) break;
        stmt += '\n' + lines[i];
      }
      if (/from\s*['"]/.test(stmt)) throw new Error(`Re-exports not supported in ${filePath}:\n${stmt}`);
      i += 1;
      continue;
    }

    keptLines.push(
      line.replace(/^(\s*)export\s+(?=(?:async\s+function|function|const|let|var|class)\b)/, '$1')
    );
    i += 1;
  }

  return { imports, strippedCode: keptLines.join('\n').replace(/^\n+/, '') };
}

function collectModulesInOrder(entryPath) {
  const visited = new Set();
  const visiting = new Set();
  const ordered = [];

  function visit(absPath) {
    const canonical = path.resolve(absPath);
    if (visited.has(canonical)) return;
    if (visiting.has(canonical)) {
      throw new Error(`Circular dependency detected involving: ${path.relative(srcDir, canonical)}`);
    }
    visiting.add(canonical);
    const raw = fs.readFileSync(canonical, 'utf8');
    const { imports, strippedCode } = parseStaticImports(raw, canonical);
    for (const spec of imports) {
      if (!spec.startsWith('.')) {
        throw new Error(`External import "${spec}" not allowed (offline build): ${canonical}`);
      }
      const resolved = path.resolve(path.dirname(canonical), spec);
      if (!fs.existsSync(resolved)) {
        throw new Error(`Missing module "${spec}" imported by ${canonical}`);
      }
      visit(resolved);
    }
    visiting.delete(canonical);
    visited.add(canonical);
    ordered.push({
      path: canonical,
      rel: path.relative(srcDir, canonical).replace(/\\/g, '/'),
      code: strippedCode
    });
  }

  visit(entryPath);
  return ordered;
}

function checkTopLevelCollisions(modules) {
  const seen = new Map();
  const declRe = /^(?:async\s+function|function|const|let|var|class)\s+([A-Za-z_$][A-Za-z0-9_$]*)/;
  for (const mod of modules) {
    for (const line of mod.code.split('\n')) {
      const m = line.match(declRe);
      if (!m) continue;
      const name = m[1];
      if (seen.has(name)) {
        throw new Error(`Duplicate top-level identifier "${name}" in src/${mod.rel} (already declared in src/${seen.get(name)})`);
      }
      seen.set(name, mod.rel);
    }
  }
}

function copyIfPresent(srcPath, destPath) {
  if (!fs.existsSync(srcPath) || path.resolve(srcPath) === path.resolve(destPath)) return;
  fs.cpSync(srcPath, destPath, { recursive: true, force: true });
}

if (!fs.existsSync(indexHtmlPath)) {
  throw new Error(`Missing ${indexHtmlPath}`);
}

const rawHtml = fs.readFileSync(indexHtmlPath, 'utf8').replace(/\r\n/g, '\n');

const cssLinks = [];
const linkRe = /^[ \t]*<link\s+rel="stylesheet"\s+href="([^"]+)"\s*>[ \t]*(?:\n|$)/gm;
let linkMatch;
while ((linkMatch = linkRe.exec(rawHtml)) !== null) {
  cssLinks.push(linkMatch[1]);
}
if (cssLinks.length === 0) throw new Error('No <link rel="stylesheet" href="..."> tags found in src/index.html');

const cssBundle = cssLinks.map((href) => {
  const cssPath = path.resolve(srcDir, href);
  if (!fs.existsSync(cssPath)) throw new Error(`Missing CSS file: ${cssPath}`);
  return fs.readFileSync(cssPath, 'utf8').replace(/\r\n/g, '\n').trimEnd();
}).join('\n\n');

let firstLinkReplaced = false;
let bundledHtml = rawHtml.replace(linkRe, () => {
  if (!firstLinkReplaced) {
    firstLinkReplaced = true;
    return `  <style>\n${cssBundle}\n    </style>\n`;
  }
  return '';
});

const scriptTagRe = /<script\s+type="module"\s+src="([^"]+)"\s*><\/script>/;
const scriptTagMatch = bundledHtml.match(scriptTagRe);
if (!scriptTagMatch) throw new Error('Missing <script type="module" src="..."></script> in src/index.html');

const entryJsPath = path.resolve(srcDir, scriptTagMatch[1]);
const modules = collectModulesInOrder(entryJsPath);
checkTopLevelCollisions(modules);

const jsBundle = modules
  .map((m) => `    /* === src/${m.rel} === */\n${m.code.split('\n').map((l) => (l ? '    ' + l : '')).join('\n').trimEnd()}`)
  .join('\n\n');

// Syntax-check combined bundle before writing deliverable
new vm.Script(jsBundle, { filename: 'Rutinitas.bundle.js' });
bundledHtml = bundledHtml.replace(scriptTagRe, () => `<script>\n${jsBundle}\n  </script>`);

const outDir = path.dirname(outPath);
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(outPath, bundledHtml, 'utf8');

// Copy offline mushaf & font assets if present alongside build.mjs
copyIfPresent(path.join(__dirname, 'quran-mushaf.json'), path.join(outDir, 'quran-mushaf.json'));
copyIfPresent(path.join(__dirname, 'fonts'), path.join(outDir, 'fonts'));

console.log(`Built ${path.relative(__dirname, outPath) || outPath} (${modules.length} JS modules, ${cssLinks.length} CSS files).`);