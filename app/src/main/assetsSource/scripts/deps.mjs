// scripts/deps.mjs
// Usage:
//   node scripts/deps.mjs src/domain/ibadah.js src/state/reducer.js
//   node scripts/deps.mjs --stage src/domain/ibadah.js src/state/reducer.js
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const doStage = args.includes('--stage');
const targets = args.filter((a) => !a.startsWith('--')).map((a) => path.normalize(a).replace(/\\/g, '/'));

if (targets.length === 0) {
  console.log('Usage: node scripts/deps.mjs [--stage] src/path/file1.js [file2.js ...]');
  process.exit(1);
}

const allFiles = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const full = path.join(dir, entry.name).replace(/\\/g, '/');
    if (entry.isDirectory()) walk(full);
    else if (/\.(js|mjs)$/.test(entry.name)) allFiles.push(full);
  }
}
walk('src');

const importsMap = new Map();
const importedByMap = new Map();
allFiles.forEach((f) => {
  importsMap.set(f, new Set());
  importedByMap.set(f, new Set());
});

const importRe = /(?:import\s+[\s\S]*?\s+from\s+|import\s+)['"]([^'"]+)['"]/g;
for (const file of allFiles) {
  const code = fs.readFileSync(file, 'utf8');
  let m;
  while ((m = importRe.exec(code)) !== null) {
    const spec = m[1];
    if (!spec.startsWith('.')) continue;
    const resolved = path.normalize(path.join(path.dirname(file), spec)).replace(/\\/g, '/');
    if (importsMap.has(resolved)) {
      importsMap.get(file).add(resolved);
      importedByMap.get(resolved).add(file);
    }
  }
}

const forward = new Set();
const reverse = new Set();
for (const t of targets) {
  if (!importsMap.has(t)) {
    console.warn('Not found in src/:', t);
    continue;
  }
  importsMap.get(t).forEach((d) => { if (!targets.includes(d)) forward.add(d); });
  importedByMap.get(t).forEach((u) => { if (!targets.includes(u)) reverse.add(u); });
}

console.log('\n=== EDIT TARGETS ===');
targets.forEach((f) => console.log(' ', f));
console.log('\n=== IMPORTS (Read-only dependencies used by targets) ===');
[...forward].sort().forEach((f) => console.log(' ', f));
console.log('\n=== IMPORTED BY (Reverse callers that depend on targets!) ===');
[...reverse].sort().forEach((f) => console.log(' ', f));

if (doStage) {
  const outDir = path.resolve('ai_upload');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(outDir, { recursive: true });
  const bundleSet = new Set([...targets, ...forward, ...reverse]);
  bundleSet.delete('src/data/mushaf-line-data.js');
  for (const f of bundleSet) {
    fs.copyFileSync(f, path.join(outDir, f.replace(/\//g, '__') + '.txt'));
  }
  if (fs.existsSync('Rutinitas_test.js')) {
    fs.copyFileSync('Rutinitas_test.js', path.join(outDir, 'Rutinitas_test.js.txt'));
  }
  console.log(`\nStaged ${bundleSet.size} src files (+ Rutinitas_test.js) into ai_upload/`);
}