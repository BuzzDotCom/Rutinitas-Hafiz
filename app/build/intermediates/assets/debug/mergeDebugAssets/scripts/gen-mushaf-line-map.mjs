// scripts/gen-mushaf-line-map.mjs
import fs from 'node:fs';
import path from 'node:path';
import { getCumulativeAyahIndex, MUSHAF_PAGE_START_CUM } from '../src/data/mushaf.js';

const inputJson = path.resolve(process.cwd(), process.argv[2] || 'quran-mushaf.json');
const outDataPath = path.resolve(process.cwd(), process.argv[3] || 'src/data/mushaf-line-data.js');

const raw = fs.readFileSync(inputJson, 'utf8').replace(/^\uFEFF/, '');
const parsed = JSON.parse(raw);
if (!parsed || !Array.isArray(parsed.pages) || parsed.pages.length !== 604) {
  throw new Error('quran-mushaf.json must contain 604 pages.');
}

const pageTokens = [];
for (let pg = 1; pg <= 604; pg += 1) {
  const lines = parsed.pages[pg - 1];
  const baseCum = MUSHAF_PAGE_START_CUM[pg];
  const totalLines = Math.max(...lines.map((l) => Number(l.n) || 0), lines.length);
  const ayahPairs = lines
    .filter((l) => l && l.t === 'ayah' && Array.isArray(l.w) && l.w.length > 0)
    .sort((a, b) => Number(a.n) - Number(b.n))
    .map((l) => {
      const first = l.w[0];
      const last = l.w[l.w.length - 1];
      const sOff = getCumulativeAyahIndex(first[0], first[1]) - baseCum;
      const eOff = getCumulativeAyahIndex(last[0], last[1]) - baseCum;
      return `${Number(l.n)}:${sOff}:${eOff}`;
    });
  pageTokens.push(`${totalLines};${ayahPairs.join(',')}`);
}

const out = `// Auto-generated from quran-mushaf.json by scripts/gen-mushaf-line-map.mjs
export const MUSHAF_LINE_DATA = ${JSON.stringify(pageTokens.join('|'))};
`;
fs.mkdirSync(path.dirname(outDataPath), { recursive: true });
fs.writeFileSync(outDataPath, out, 'utf8');
console.log(`Generated ${outDataPath} (${(Buffer.byteLength(out) / 1024).toFixed(1)} KB)`);