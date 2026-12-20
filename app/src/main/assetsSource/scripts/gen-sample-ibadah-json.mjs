// scripts/gen-sample-ibadah-json.mjs
import fs from 'node:fs';
import path from 'node:path';

const now = new Date();
const toLocalStr = (dt) => {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

// Deterministic pseudo-random generator
let seed = 20261219;
const rand = () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 0x100000000;
};

const ibadahLogs = {};
const PRAYER_KEYS = ['subuh', 'dzuhur', 'ashar', 'maghrib', 'isya'];

// Generate ~335 days ending yesterday (leaving today partially open to test live quick-log!)
for (let daysAgo = 335; daysAgo >= 1; daysAgo -= 1) {
  const dt = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  const dateStr = toLocalStr(dt);
  const dow = dt.getDay();

  // Progress from early year (sparse/late) -> recent months (consistent Berjamaah)
  const progress = (335 - daysAgo) / 335; // 0.0 -> 1.0

  // Leave realistic "Tidak Terdata" gap days (more early on, occasional recently)
  const skipWholeDayProb = progress < 0.25 ? 0.45 : (progress < 0.6 ? 0.18 : 0.07);
  if (rand() < skipWholeDayProb) continue;

  const p = {};
  PRAYER_KEYS.forEach((pk) => {
    // Realistic partial unrecorded prayers (~5-12%)
    if (rand() < (progress < 0.4 ? 0.16 : 0.06)) return;
    const r = rand();
    // Berjamaah rate climbs from ~25% early on to ~70% recently (with Maghrib strongest, Subuh/Dzuhur improving)
    const bonus = pk === 'maghrib' ? 0.12 : (pk === 'dzuhur' ? -0.08 : 0);
    const jThresh = Math.min(0.85, 0.22 + progress * 0.5 + bonus);
    const aThresh = Math.min(0.96, jThresh + 0.22);
    if (r < jThresh) p[pk] = 'j';
    else if (r < aThresh) p[pk] = 'a';
    else p[pk] = 'l';
  });

  const n = [];
  if (rand() < 0.2 + progress * 0.4) n.push('tahajjud');
  if (rand() < 0.35 + progress * 0.45) n.push('dzikir_pagi');
  if (rand() < 0.25 + progress * 0.4) n.push('dhuha');
  if (rand() < 0.3 + progress * 0.45) n.push('dzikir_petang');
  if ((dow === 1 || dow === 4) && rand() < 0.4 + progress * 0.5) n.push('puasa_senin_kamis');

  let r = 0;
  if (rand() < 0.3 + progress * 0.55) {
    const expectedR = 2 + progress * 5 + (rand() * 3 - 1);
    r = Math.max(1, Math.min(8, Math.round(expectedR)));
  }

  if (Object.keys(p).length > 0 || n.length > 0 || r > 0) {
    ibadahLogs[dateStr] = {
      ...(Object.keys(p).length ? { p } : {}),
      ...(n.length ? { n } : {}),
      ...(r > 0 ? { r } : {})
    };
  }
}

// Add sample partial entry for today (Subuh logged, leaving rest open to tap)
const todayStr = toLocalStr(now);
ibadahLogs[todayStr] = {
  p: { subuh: 'j' },
  n: ['dzikir_pagi'],
  r: 2
};

const sampleRoutine = [
  {
    id: 'daily_dzuhur_hifz',
    title: 'Dzuhur + Penguatan Hafalan Siang',
    protocol: 'Shalat Dzuhur, 15 menit cek hafalan.',
    anchor: { type: 'prayer', prayer: 'dzuhur', offsetMins: 15 },
    windowMins: 30,
    durationMins: 15,
    isFlexible: true,
    startGated: true,
    includeHifzTarget: true,
    isCommute: false,
    conflictPolicy: 'shift',
    layer: 'custom',
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    enabled: true
  }
];

const bundle = {
  schemaVersion: 10,
  exportedAt: now.toISOString(),
  appearanceSettings: {
    themePreference: 'system',
    language: 'id',
    timeFormat: '12h'
  },
  activeRoutineProfileId: 'profile_1',
  routineProfiles: {
    profile_1: { name: 'Profil 1', customRoutines: sampleRoutine },
    profile_2: { name: 'Profil 2', customRoutines: [] },
    profile_3: { name: 'Profil 3', customRoutines: [] }
  },
  customRoutines: sampleRoutine,
  hifzProgress: {
    hifzEnabled: true,
    phaseDay: 1,
    sabaqMode: 'quarter_page',
    targetRange: {
      targetJuz: 0,
      startPage: 1,
      endPage: 604,
      startSurah: 1,
      startAyah: 1,
      endSurah: 114,
      endAyah: 6
    },
    pagesPerDay: 2,
    ayahsPerDay: 10,
    sundayNewSabaq: false,
    memorizedUnits: [],
    readingCursor: null,
    priorJuzList: [30],
    sabaqFrozen: false,
    sabaqManualFrozen: false,
    lvPace: 10,
    lvMaghribEnabled: false,
    HighVolumeJuzPerDay: 1,
    HighVolumeMaghribOn: false,
    manzilCursor: { kind: 'page', value: 582 }
  },
  prayerSettings: {
    prayerSource: 'manual',
    manualPrayerTimes: {
      subuh: '04:30',
      dzuhur: '11:50',
      ashar: '15:10',
      maghrib: '17:55',
      isya: '19:08'
    },
    gpsLocation: {
      lat: -6.9175,
      lon: 107.6191,
      label: 'Default Bandung',
      tzOffsetHours: 7,
      hasFix: false
    },
    gpsMethod: 'kemenag',
    subuhOffsetMins: 15
  },
  ibadahData: {
    ibadahPresets: {
      prayer_5: true,
      tahajjud: true,
      dzikir_pagi: true,
      dhuha: true,
      rawatib: true,
      dzikir_petang: true,
      puasa_senin_kamis: true
    },
    ibadahLogs
  }
};

const outPath = path.resolve(process.cwd(), 'sample-ibadah-12m.json');
fs.writeFileSync(outPath, JSON.stringify(bundle, null, 2), 'utf8');
console.log(`Generated ${outPath} (${Object.keys(ibadahLogs).length} logged days across 12 months)`);