// scripts/src-txt.mjs
import fs from 'node:fs';
import path from 'node:path';

const mode = process.argv[2];
if (mode !== 'txt' && mode !== 'restore') {
  console.log('Usage:\n  node scripts/src-txt.mjs txt      (rename src/**/* -> *.txt)\n  node scripts/src-txt.mjs restore  (restore src/**/*.txt -> original)');
  process.exit(1);
}

const srcRoot = path.resolve(process.cwd(), 'src');
if (!fs.existsSync(srcRoot)) {
  console.error('Folder src/ not found in', process.cwd());
  process.exit(1);
}

let count = 0;

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }

    if (mode === 'txt') {
      if (/\.(js|mjs|css|html)$/i.test(entry.name) && !entry.name.endsWith('.txt')) {
        const next = `${full}.txt`;
        if (fs.existsSync(next)) {
          console.warn(`Skipped (already exists): ${next}`);
          continue;
        }
        fs.renameSync(full, next);
        count += 1;
      }
    } else if (mode === 'restore') {
      if (/\.(js|mjs|css|html)\.txt$/i.test(entry.name)) {
        const next = full.slice(0, -4);
        if (fs.existsSync(next)) {
          console.warn(`Skipped (already exists): ${next}`);
          continue;
        }
        fs.renameSync(full, next);
        count += 1;
      }
    }
  }
}

walk(srcRoot);
console.log(
  mode === 'txt'
    ? `Renamed ${count} files in src/ to *.txt`
    : `Restored ${count} files in src/ to original extensions`
);