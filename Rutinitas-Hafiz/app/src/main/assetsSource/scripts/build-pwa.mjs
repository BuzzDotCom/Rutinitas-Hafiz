#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const [, , inputHtmlArg, outDirArg, shaArg] = process.argv;
if (!inputHtmlArg || !outDirArg || !shaArg) {
  console.error('Usage: node build-pwa.mjs <built-html> <out-dir> <git-sha>');
  process.exit(1);
}

const inputHtmlPath = path.resolve(inputHtmlArg);
const outDir = path.resolve(outDirArg);
const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..', '..', '..', '..');
const cacheName = `rutinitas-pwa-${shaArg}`;

fs.mkdirSync(outDir, { recursive: true });

// Match exact Android launcher background color from colors.xml (fallback #15745A)
let bgHex = '#15745A';
const colorsXmlPath = path.join(repoRoot,'app', 'src', 'main', 'res', 'values', 'colors.xml');
if (fs.existsSync(colorsXmlPath)) {
  const colorsXml = fs.readFileSync(colorsXmlPath, 'utf8');
  const m = colorsXml.match(/name="ic_launcher_background"[^>]*>\s*(#[0-9a-fA-F]{6})\s*</);
  if (m) bgHex = m[1];
}
const bgR = parseInt(bgHex.slice(1, 3), 16);
const bgG = parseInt(bgHex.slice(3, 5), 16);
const bgB = parseInt(bgHex.slice(5, 7), 16);
const fgR = 255;
const fgG = 255;
const fgB = 255;

function cubicAt(p0, p1, p2, p3, t) {
  const mt = 1 - t;
  return mt * mt * mt * p0 + 3 * mt * mt * t * p1 + 3 * mt * t * t * p2 + t * t * t * p3;
}

const crescentCurves = [
  [[61, 24], [43, 23], [28, 37], [28, 54]],
  [[28, 54], [28, 72], [43, 85], [61, 83]],
  [[61, 83], [49, 78], [42, 67], [42, 54]],
  [[42, 54], [42, 41], [49, 29], [61, 24]]
];
const crescentPoly = [];
for (const [p0, p1, p2, p3] of crescentCurves) {
  const steps = 512;
  for (let i = 0; i < steps; i += 1) {
    const t = i / steps;
    crescentPoly.push([cubicAt(p0[0], p1[0], p2[0], p3[0], t), cubicAt(p0[1], p1[1], p2[1], p3[1], t)]);
  }
}

const starPoly = [[76, 31], [78, 36], [83, 38], [78, 40], [76, 45], [74, 40], [69, 38], [74, 36]];

function buildEdgeList(poly) {
  const edges = [];
  let minY = Infinity;
  let maxY = -Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi < minY) minY = yi;
    if (yi > maxY) maxY = yi;
    if (yi === yj) continue;
    edges.push({
      xi,
      yi,
      yj,
      yMin: yi < yj ? yi : yj,
      yMax: yi < yj ? yj : yi,
      invSlope: (xj - xi) / (yj - yi)
    });
  }
  return { edges, minY, maxY };
}

const crescentShape = buildEdgeList(crescentPoly);
const starShape = buildEdgeList(starPoly);

function getScanlineIntervals(shape, y) {
  if (y < shape.minY || y > shape.maxY) return [];
  const xs = [];
  const edges = shape.edges;
  for (let i = 0; i < edges.length; i += 1) {
    const e = edges[i];
    if (y >= e.yMin && y <= e.yMax && ((e.yi > y) !== (e.yj > y))) {
      xs.push(e.xi + (y - e.yi) * e.invSlope);
    }
  }
  if (xs.length < 2) return [];
  xs.sort((a, b) => a - b);
  const intervals = [];
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1] > xs[i]) intervals.push([xs[i], xs[i + 1]]);
  }
  return intervals;
}

function getCombinedIntervalsAtY(y) {
  const c = getScanlineIntervals(crescentShape, y);
  const s = getScanlineIntervals(starShape, y);
  if (!c.length) return s;
  if (!s.length) return c;
  const all = c.concat(s);
  all.sort((a, b) => a[0] - b[0]);
  const merged = [all[0]];
  for (let i = 1; i < all.length; i += 1) {
    const last = merged[merged.length - 1];
    const cur = all[i];
    if (cur[0] <= last[1]) {
      if (cur[1] > last[1]) last[1] = cur[1];
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n += 1) {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[n] = c;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
  return Buffer.concat([len, t, data, crc]);
}

function roundedRectAlpha(px, py, size, radius) {
  const half = size * 0.5;
  const qx = Math.abs(px - half) - (half - radius);
  const qy = Math.abs(py - half) - (half - radius);
  const dist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
  if (dist <= -0.5) return 1;
  if (dist >= 0.5) return 0;
  return 0.5 - dist;
}

function makeExactApkIcon(size, filePath, opts) {
  const isMaskable = Boolean(opts && opts.maskable);
  const isRounded = Boolean(opts && opts.rounded);
  const viewMin = isMaskable ? 0 : 15;
  const viewSpan = isMaskable ? 108 : 78;
  const cornerRadius = size * 0.225;
  const rowSize = 1 + size * 4;
  const raw = Buffer.alloc(rowSize * size);
  const grid = 8;
  const invGrid = 1 / grid;
  const pxSpan = viewSpan / size;
  const invPxSpan = size / viewSpan;
  const rowCov = new Float64Array(size);
  const dR = fgR - bgR;
  const dG = fgG - bgG;
  const dB = fgB - bgB;

  for (let y = 0; y < size; y += 1) {
    rowCov.fill(0);
    for (let sy = 0; sy < grid; sy += 1) {
      const vy = viewMin + (y + (sy + 0.5) * invGrid) * pxSpan;
      const intervals = getCombinedIntervalsAtY(vy);
      if (!intervals.length) continue;
      for (let k = 0; k < intervals.length; k += 1) {
        const a = intervals[k][0];
        const b = intervals[k][1];
        let xStart = Math.floor((a - viewMin) * invPxSpan);
        let xEnd = Math.floor((b - viewMin) * invPxSpan);
        if (xStart < 0) xStart = 0;
        if (xEnd >= size) xEnd = size - 1;
        for (let x = xStart; x <= xEnd; x += 1) {
          const vx0 = viewMin + x * pxSpan;
          const vx1 = vx0 + pxSpan;
          const lo = a > vx0 ? a : vx0;
          const hi = b < vx1 ? b : vx1;
          if (hi > lo) rowCov[x] += (hi - lo) * invPxSpan * invGrid;
        }
      }
    }

    const rowOff = y * rowSize;
    raw[rowOff] = 0;
    const py = y + 0.5;
    for (let x = 0; x < size; x += 1) {
      const alpha = isRounded ? roundedRectAlpha(x + 0.5, py, size, cornerRadius) : 1;
      const idx = rowOff + 1 + x * 4;
      if (alpha <= 0) {
        raw[idx] = 0;
        raw[idx + 1] = 0;
        raw[idx + 2] = 0;
        raw[idx + 3] = 0;
        continue;
      }
      const cov = rowCov[x];
      if (cov <= 0) {
        raw[idx] = bgR;
        raw[idx + 1] = bgG;
        raw[idx + 2] = bgB;
      } else if (cov >= 1) {
        raw[idx] = fgR;
        raw[idx + 1] = fgG;
        raw[idx + 2] = fgB;
      } else {
        raw[idx] = Math.round(bgR + dR * cov);
        raw[idx + 1] = Math.round(bgG + dG * cov);
        raw[idx + 2] = Math.round(bgB + dB * cov);
      }
      raw[idx + 3] = alpha >= 1 ? 255 : Math.round(alpha * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const png = Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw, { level: 6 })), pngChunk('IEND', Buffer.alloc(0))]);
  fs.writeFileSync(filePath, png);
}

makeExactApkIcon(192, path.join(outDir, 'icon-192.png'), { maskable: false, rounded: true });
makeExactApkIcon(512, path.join(outDir, 'icon-512.png'), { maskable: false, rounded: true });
makeExactApkIcon(512, path.join(outDir, 'icon-maskable-512.png'), { maskable: true, rounded: false });
makeExactApkIcon(180, path.join(outDir, 'apple-touch-icon.png'), { maskable: false, rounded: false });

const svgIcon = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108">',
  `  <rect width="108" height="108" rx="24" fill="${bgHex}"/>`,
  '  <g transform="translate(54 54) scale(1.38) translate(-54 -54)">',
  '    <path fill="#FFFFFF" d="M61,24 C43,23 28,37 28,54 C28,72 43,85 61,83 C49,78 42,67 42,54 C42,41 49,29 61,24 Z"/>',
  '    <path fill="#FFFFFF" d="M76,31 L78,36 L83,38 L78,40 L76,45 L74,40 L69,38 L74,36 Z"/>',
  '  </g>',
  '</svg>'
].join('\n');
fs.writeFileSync(path.join(outDir, 'icon.svg'), svgIcon, 'utf8');

let appName = 'Rutinitas Hafiz';
const stringsXmlPath = path.join(repoRoot, 'app', 'src', 'main', 'res', 'values', 'strings.xml');
if (fs.existsSync(stringsXmlPath)) {
  const stringsXml = fs.readFileSync(stringsXmlPath, 'utf8');
  const m = stringsXml.match(/name="app_name"[^>]*>\s*([^<]+?)\s*</);
  if (m) appName = m[1].replace(/\\'/g, "'");
}

const manifest = {
  name: appName,
  short_name: appName,
  description: "Tracker Rutinitas dan Hafalan & Muraja'ah harian otomatis",
  start_url: './',
  scope: './',
  display: 'standalone',
  orientation: 'portrait',
  background_color: '#F5F7F3',
  theme_color: '#F5F7F3',
  icons: [
    { src: './icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: './icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: './icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    { src: './icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' }
  ]
};
fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

let html = fs.readFileSync(inputHtmlPath, 'utf8');
html = html.replace(/manifest-src\s+data:\s*;/i, "manifest-src 'self' data:;");

const themeMetas = [
  '<meta name="theme-color" id="pwaThemeColor" content="#F5F7F3">',
  '<meta name="color-scheme" id="pwaColorScheme" content="light dark">'
].join('\n  ');
if (/<meta[^>]*name=["']theme-color["'][^>]*>/i.test(html)) {
  html = html.replace(/<meta[^>]*name=["']theme-color["'][^>]*>/i, themeMetas);
} else {
  html = html.replace('</head>', () => `  ${themeMetas}\n</head>`);
}

html = html.replace(
  /(<meta[^>]*name=["']apple-mobile-web-app-status-bar-style["'][^>]*content=["'])[^"']*(["'][^>]*>)/i,
  '$1black-translucent$2'
);
html = html.replace(
  /(<meta[^>]*name=["']apple-mobile-web-app-title["'][^>]*content=["'])[^"']*(["'][^>]*>)/i,
  `$1${appName}$2`
);
html = html.replace(
  /(<meta[^>]*name=["']application-name["'][^>]*content=["'])[^"']*(["'][^>]*>)/i,
  `$1${appName}$2`
);

const manifestAndIcons = [
  '<link rel="manifest" href="./manifest.json">',
  '<link rel="icon" type="image/svg+xml" href="./icon.svg">',
  '<link rel="icon" type="image/png" sizes="192x192" href="./icon-192.png">',
  '<link rel="apple-touch-icon" href="./apple-touch-icon.png">'
].join('\n  ');
if (/<link[^>]*rel=["']manifest["'][^>]*>/i.test(html)) {
  html = html.replace(/<link[^>]*rel=["']manifest["'][^>]*>/i, manifestAndIcons);
} else {
  html = html.replace('</head>', () => `  ${manifestAndIcons}\n</head>`);
}

const pwaScripts = `<script>
(function() {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("./sw.js").catch(function() {});
  }
  function isDarkMode() {
    var attr = (document.documentElement.getAttribute("data-theme") || "").toLowerCase();
    if (attr === "dark") return true;
    if (attr === "light") return false;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  function syncPwaSystemBars() {
    var isDark = isDarkMode();
    var scheme = isDark ? "dark" : "light";
    var htmlEl = document.documentElement;
    var body = document.body;
    htmlEl.style.colorScheme = scheme;
    var schemeMeta = document.getElementById("pwaColorScheme");
    if (schemeMeta) schemeMeta.setAttribute("content", scheme);
    var tokenBg = getComputedStyle(htmlEl).getPropertyValue("--bg-pure").trim();
    var bg = tokenBg || (isDark ? "#0F1612" : "#F5F7F3");
    htmlEl.style.backgroundColor = bg;
    if (body) body.style.backgroundColor = bg;
    var themeMeta = document.getElementById("pwaThemeColor");
    if (themeMeta) themeMeta.setAttribute("content", bg);
  }
  syncPwaSystemBars();
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", syncPwaSystemBars);
  }
  window.addEventListener("load", syncPwaSystemBars);
  new MutationObserver(syncPwaSystemBars).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme", "class", "style"]
  });
  if (window.matchMedia) {
    var mq = window.matchMedia("(prefers-color-scheme: dark)");
    if (mq.addEventListener) mq.addEventListener("change", syncPwaSystemBars);
  }
})();
</script>\n</body>`;

// [PWA-SAFE-BODY-INJECT] Replace the closing </body> tag at the end, never an earlier JS string literal.
const bodyCloseIdx = html.lastIndexOf('</body>');
if (bodyCloseIdx < 0) {
  throw new Error('Missing closing </body> tag in built HTML');
}
html = html.slice(0, bodyCloseIdx) + pwaScripts + html.slice(bodyCloseIdx + '</body>'.length);

const finalIndexPath = path.join(outDir, 'index.html');
fs.writeFileSync(finalIndexPath, html, 'utf8');
if (path.resolve(inputHtmlPath) !== path.resolve(finalIndexPath)) {
  fs.unlinkSync(inputHtmlPath);
}

const swCode = `const CACHE_NAME = ${JSON.stringify(cacheName)};
const QUL_RUNTIME_CACHE = "rutinitas-qul-runtime-v1";
const STATIC_ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icon-192.png",
  "./icon-512.png",
  "./icon-maskable-512.png",
  "./apple-touch-icon.png",
  "./icon.svg",
  "./quran-mushaf.json",
  "./fonts/Inter-Regular.otf",
  "./fonts/Inter-SemiBold.otf",
  "./fonts/JetBrainsMono-Regular.ttf",
  "./fonts/JetBrainsMono-Bold.ttf",
  "./fonts/UthmanicHafs.woff2"
];

function isArchiveAsset(pathname) {
  return /\\.(zip|bz2|gz|tar|db)$/i.test(pathname);
}

function isQulRuntimeJson(pathname) {
  return pathname.includes("/qul/") && /\\.json$/i.test(pathname) && !isArchiveAsset(pathname);
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((c) => c.addAll(STATIC_ASSETS)).then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME && k !== QUL_RUNTIME_CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET") return;
  const req = event.request;
  const url = new URL(req.url);
  if (isArchiveAsset(url.pathname)) return;
  if (req.mode === "navigate" || req.destination === "document") {
    event.respondWith(
      fetch(req)
        .then((res) => {
          const copy = res.clone();
          caches.open(CACHE_NAME).then((c) => c.put("./index.html", copy));
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }
  if (isQulRuntimeJson(url.pathname)) {
    event.respondWith(
      caches.open(QUL_RUNTIME_CACHE).then((cache) =>
        cache.match(req, { ignoreSearch: true }).then((cached) => {
          if (cached) return cached;
          return fetch(req).then((res) => {
            if (res && res.ok) cache.put(req, res.clone());
            return res;
          });
        })
      )
    );
    return;
  }
  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => cached || fetch(req))
  );
});
`;
// Copy QUL runtime JSON directory (excluding any archives/.md) if present alongside the built HTML
const builtQulDir = path.join(path.dirname(inputHtmlPath), 'qul');
if (fs.existsSync(builtQulDir) && path.resolve(builtQulDir) !== path.resolve(path.join(outDir, 'qul'))) {
  fs.cpSync(builtQulDir, path.join(outDir, 'qul'), {
    recursive: true,
    force: true,
    filter: (src) => !/\.(zip|bz2|gz|tar|db|md)$/i.test(src)
  });
}
fs.writeFileSync(path.join(outDir, 'sw.js'), swCode, 'utf8');
console.log(`Built PWA site at ${outDir}`);