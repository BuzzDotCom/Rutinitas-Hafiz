#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const args = process.argv.slice(2);
const outFlagIdx = args.indexOf('--out');
const enableCore = args.includes('--core');
const enableMinify = args.includes('--minify');
const enableSourceMap = args.includes('--sourcemap');

const srcDir = path.join(__dirname, 'src');

if (enableCore) {
  const coreEntryPath = path.join(srcDir, 'core-entry.js');
  if (!fs.existsSync(coreEntryPath)) {
    throw new Error(`Missing ${coreEntryPath}`);
  }
  const coreOutPath = outFlagIdx >= 0 && args[outFlagIdx + 1]
    ? path.resolve(process.cwd(), args[outFlagIdx + 1])
    : path.resolve(__dirname, '..', 'assets', 'core.js');
  const coreResult = await esbuild.build({
    entryPoints: [coreEntryPath],
    bundle: true,
    format: 'iife',
    platform: 'neutral',
    target: 'es2020',
    write: false,
    minify: enableMinify,
    sourcemap: enableSourceMap ? 'inline' : false,
    banner: { js: "'use strict';" },
    define: { __DEV__: enableMinify ? 'false' : 'true' }
  });
  const coreCode = coreResult.outputFiles[0].text.trimEnd() + '\n';
  fs.mkdirSync(path.dirname(coreOutPath), { recursive: true });
  fs.writeFileSync(coreOutPath, coreCode, 'utf8');
  console.log(`Built core bundle ${path.relative(__dirname, coreOutPath) || coreOutPath} (${Buffer.byteLength(coreCode, 'utf8')} bytes)`);
  process.exit(0);
}

const outPath = outFlagIdx >= 0 && args[outFlagIdx + 1]
  ? path.resolve(process.cwd(), args[outFlagIdx + 1])
  : path.resolve(__dirname, '..', 'assets', 'Rutinitas.html');
const outDir = path.dirname(outPath);
const indexHtmlPath = path.join(srcDir, 'index.html');
if (!fs.existsSync(indexHtmlPath)) {
  throw new Error(`Missing ${indexHtmlPath}`);
}

const rawHtml = fs.readFileSync(indexHtmlPath, 'utf8').replace(/\r\n/g, '\n');

// 1. Read CSS files with per-file /*! === ... === */ banners (minify via esbuild when --minify is enabled)
const cssLinks = [];
const linkRe = /^[ \t]*<link\s+rel="stylesheet"\s+href="([^"]+)"\s*>[ \t]*(?:\n|$)/gm;
let linkMatch;
while ((linkMatch = linkRe.exec(rawHtml)) !== null) {
  cssLinks.push(linkMatch[1]);
}
if (cssLinks.length === 0) throw new Error('No <link rel="stylesheet" href="..."> tags found in src/index.html');

const rawCss = cssLinks.map((href) => {
  const cssPath = path.resolve(srcDir, href);
  if (!fs.existsSync(cssPath)) throw new Error(`Missing CSS file: ${cssPath}`);
  const cssBody = fs.readFileSync(cssPath, 'utf8').replace(/\r\n/g, '\n').trimEnd();
  return `/*! === src/${href.replace(/\\/g, '/')} === */\n${cssBody}`;
}).join('\n\n');

let cssBundle = rawCss.trimEnd();
if (enableMinify) {
  const cssResult = await esbuild.transform(rawCss, {
    loader: 'css',
    minify: true,
    legalComments: 'inline'
  });
  cssBundle = cssResult.code.trimEnd();
}

// 2. Bundle JS with an onLoad plugin that marks each module file name inline
const scriptTagRe = /<script\s+type="module"\s+src="([^"]+)"\s*><\/script>/;
const scriptTagMatch = rawHtml.match(scriptTagRe);
if (!scriptTagMatch) throw new Error('Missing <script type="module" src="..."></script> in src/index.html');

const fileBannerPlugin = {
  name: 'file-banner-markers',
  setup(build) {
    build.onLoad({ filter: /\.(?:js|mjs)$/, namespace: 'file' }, async (onLoadArgs) => {
      const relPath = path.relative(__dirname, onLoadArgs.path).replace(/\\/g, '/');
      const contents = await fs.promises.readFile(onLoadArgs.path, 'utf8');
      return {
        contents: `/*! === ${relPath} === */\n${contents}`,
        loader: 'js',
        resolveDir: path.dirname(onLoadArgs.path)
      };
    });
  }
};

const entryJsPath = path.resolve(srcDir, scriptTagMatch[1]);
const jsResult = await esbuild.build({
  entryPoints: [entryJsPath],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2020',
  write: false,
  outdir: outDir,
  minify: enableMinify,
  legalComments: 'inline',
  sourcemap: enableSourceMap ? 'inline' : false,
  banner: { js: "'use strict';" },
  define: { __DEV__: enableMinify ? 'false' : 'true' },
  plugins: [fileBannerPlugin]
});
const jsBundle = jsResult.outputFiles[0].text.trimEnd();

// 3. Inject marked CSS and JS into a single HTML file
let firstLinkReplaced = false;
let bundledHtml = rawHtml.replace(linkRe, () => {
  if (!firstLinkReplaced) {
    firstLinkReplaced = true;
    return `  <style>\n${cssBundle}\n  </style>\n`;
  }
  return '';
});
bundledHtml = bundledHtml.replace(scriptTagRe, () => `<script>\n${jsBundle}\n  </script>`);

// 4. Write Rutinitas.html (default ../assets/Rutinitas.html) and copy runtime assets alongside it
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(outPath, bundledHtml, 'utf8');

for (const asset of ['quran-mushaf.json', 'fonts']) {
  const srcAsset = path.join(__dirname, asset);
  const destAsset = path.join(outDir, asset);
  if (fs.existsSync(srcAsset) && path.resolve(srcAsset) !== path.resolve(destAsset)) {
    fs.cpSync(srcAsset, destAsset, { recursive: true, force: true });
  }
}

// Split & copy extracted QUL JSON datasets lazily into <outDir>/qul/ (skips .zip/.bz2/.db/.md)
const qulDir = path.resolve(__dirname, '..', '..', '..', '..', 'qul');
const qulOutDir = path.join(outDir, 'qul');
if (fs.existsSync(qulDir)) {
  const { buildQulAssets } = await import('./scripts/build-qul-assets.mjs');
  buildQulAssets(qulDir, qulOutDir);
} else {
  console.warn(`[qul] Skipping QUL assets (not found at ${qulDir})`);
}

console.log(`Built ${path.relative(__dirname, outPath) || outPath}`);