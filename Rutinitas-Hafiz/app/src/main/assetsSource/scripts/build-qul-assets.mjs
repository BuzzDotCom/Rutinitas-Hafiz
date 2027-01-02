#!/usr/bin/env node
/**
 * Splits extracted QUL JSON datasets in Rutinitas-Hafiz/qul/ into compact,
 * lazy-loadable per-surah JSON files under <outDir>/qul/.
 *
 * Explicitly excludes .zip, .bz2, .db, and .md files from output assets.
 * Preserves exact 1-indexed QUL word numbering (strips trailing "(ayah)" marker).
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const defaultQulDir = path.resolve(__dirname, '..', '..', '..', '..', 'qul');
const defaultOutDir = path.resolve(__dirname, '..', '..', 'assets', 'qul');

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function splitTranslationFile(srcFile, outSubDir) {
  const raw = JSON.parse(fs.readFileSync(srcFile, 'utf8'));
  const bySurah = new Map();
  for (const [key, val] of Object.entries(raw)) {
    const colon = key.indexOf(':');
    if (colon <= 0) continue;
    const s = key.slice(0, colon);
    const a = key.slice(colon + 1);
    if (!bySurah.has(s)) bySurah.set(s, {});
    const entry = { t: typeof val === 'string' ? val : String((val && val.t) || '') };
    if (val && typeof val === 'object' && val.f && typeof val.f === 'object' && Object.keys(val.f).length > 0) {
      entry.f = val.f;
    }
    bySurah.get(s)[a] = entry;
  }
  ensureDir(outSubDir);
  for (const [surah, map] of bySurah.entries()) {
    fs.writeFileSync(path.join(outSubDir, `${surah}.json`), JSON.stringify(map), 'utf8');
  }
  return bySurah.size;
}

function splitWbwFile(srcFile, outSubDir) {
  const raw = JSON.parse(fs.readFileSync(srcFile, 'utf8'));
  const bySurah = new Map();
  for (const [key, val] of Object.entries(raw)) {
    const parts = key.split(':');
    if (parts.length !== 3) continue;
    const s = parts[0];
    const a = parts[1];
    const w = Number(parts[2]);
    if (!Number.isInteger(w) || w < 1) continue;
    const text = String(val == null ? '' : val).trim();
    // Skip QUL end-of-ayah marker tokens such as "(1)", "(190)"
    if (/^\(\d+\)$/.test(text)) continue;
    if (!bySurah.has(s)) bySurah.set(s, {});
    const surahObj = bySurah.get(s);
    if (!surahObj[a]) surahObj[a] = {};
    // Preserve exact 1-indexed QUL word key (never shift indices on gaps like 2:181:4)
    surahObj[a][String(w)] = text;
  }
  ensureDir(outSubDir);
  for (const [surah, map] of bySurah.entries()) {
    fs.writeFileSync(path.join(outSubDir, `${surah}.json`), JSON.stringify(map), 'utf8');
  }
  return bySurah.size;
}

export function buildQulAssets(qulDir = defaultQulDir, outDir = defaultOutDir) {
  if (!fs.existsSync(qulDir)) {
    console.log(`[qul] Skipping QUL assets (not found at ${qulDir})`);
    return false;
  }
  const required = [
    ['quran-id-with-footnote-tags.json', 'tr/id', splitTranslationFile],
    ['en-sahih-international-with-footnote-tags.json', 'tr/en', splitTranslationFile],
    ['indonesian-word-by-word-translation.json', 'wbw/id', splitWbwFile],
    ['english-wbw-translation.json', 'wbw/en', splitWbwFile]
  ];
  for (const [fileName, relOut, fn] of required) {
    const src = path.join(qulDir, fileName);
    if (!fs.existsSync(src)) {
      console.warn(`[qul] Missing expected file: ${src}`);
      continue;
    }
    const count = fn(src, path.join(outDir, relOut));
    console.log(`[qul] Split ${fileName} -> qul/${relOut}/ (${count} surahs)`);
  }

  const mutOutDir = path.join(outDir, 'mutashabihat');
  ensureDir(mutOutDir);
  for (const mf of ['phrases.json', 'phrase_verses.json']) {
    const src = path.join(qulDir, mf);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(mutOutDir, mf));
      console.log(`[qul] Copied ${mf} -> qul/mutashabihat/${mf}`);
    }
  }
  return true;
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const outArg = process.argv[2] ? path.resolve(process.argv[2]) : defaultOutDir;
  const qulArg = process.argv[3] ? path.resolve(process.argv[3]) : defaultQulDir;
  buildQulAssets(qulArg, outArg);
}
