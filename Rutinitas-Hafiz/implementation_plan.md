# Implementation Plan

## Verified Codebase Audit (Corrections to the External Prompt)

| Area | External Prompt Claim | Actual Codebase Reality |
|---|---|---|
| **WebView Origin** | Assumed general local bundle | Loaded via `RutinitasAssetLoader` on `https://appassets.androidplatform.net/assets/Rutinitas.html` (zero-dependency asset loader, NOT `file://`). |
| **Auto Backup Manifest** | Unknown | `app/src/main/AndroidManifest.xml` has `android:allowBackup="false"`, and both `app/src/main/res/xml/backup_rules.xml` and `data_extraction_rules.xml` currently exclude everything (`root`, `file`, `database`, `sharedpref`, `external`). |
| **App ID / SDK / Deps** | Unknown | `app/build.gradle`: `applicationId 'com.rutinitas.hafiz'`, debug suffix `'.debug'` (`com.rutinitas.hafiz.debug`), `minSdk = 24`, `targetSdk = 36`, `versionCode 20`, `versionName "1.2"`, `buildConfig = false`, zero external dependencies. |
| **Lifecycle Hooks** | Assumed `onPause`/`onStop` | `MainActivity.java` has `onPause()` and `onResume()`, no `onStop()`, and `onDestroy()` calls `this.bgExecutor.shutdownNow()`. |
| **Manual Export (`<a download>`)** | Suggested bare `<a download>` might fail | Inside the APK, export already uses SAF `CREATE_DOCUMENT` via `RutinitasJsBridge.saveJson(fileName, jsonPayload)`. Bare `<a download>` is only the web/PWA fallback branch. Real bugs found: `stagePendingBackup()` and `onActivityResult(4104)` write backup bytes synchronously on the UI thread, and `main.js` shows `"SCHEDULE DOWNLOADED"` immediately before the user finishes or cancels the SAF picker. |
| **Full Reset UI** | Assumed "Reset Data" button exists | There is no full-data wipe button in the UI—only `resetTodayBtn` (`RESET_TODAY`) and `resetAdvancedSettingsBtn`. `RESET_ENGINE_STATE` exists only on `globalThis.__ROUTINE_ENGINE__`. |
| **Client & Native Stores** | Listed 4 client keys | Complete inventory: `localStorage['rutin_hifz_state_v10']`, `window.name` (`RUTIN_V10:` mirror), `localStorage['rutinitas_quran_reader_v1']`, `localStorage['rutinitas_lockscreen_surface']` & `localStorage['rutinitas_notification_surface']` (web fallback only), IndexedDB `RutinHifzID_BackupDB`/`state_kv`, `SharedPreferences("routine_surfaces")` (included in Auto Backup), `SharedPreferences("routine_alarms")` (excluded from Auto Backup). Ephemeral/static excluded: `pending_backup_export.json`, `rutinitas_backups_staging/`, `quran-mushaf.json`, `fonts/`, WebView caches. |
| **User-Facing Technical Text** | Not mentioned | `settings-drawer.js` exposes `v10`, `localStorage`, `IndexedDB`, `window.name`, and `Temporary Viewer / Full`. `home-renderer.js` exposes `(content://)` and `DOWNLOAD JSON`. |
| **Chrome Shortcuts in Launcher** | Not mentioned | `MainActivity.queryInstalledAppsJsonUncached()` only queries `ACTION_MAIN` + `CATEGORY_LAUNCHER`. WebAPKs appear there, but Chrome pinned shortcuts require `LauncherApps.getShortcuts(FLAG_MATCH_PINNED)` (default Home app only) plus a `CONFIRM_PIN_SHORTCUT` intent filter calling `LauncherApps.getPinItemRequest(intent).accept()`. |

[Overview]
Upgrade Rutinitas-Hafiz with a zero-dependency, crash-safe native snapshot and Android Auto Backup architecture unified with manual JSON export/import, strip all technical storage jargon from user-facing UI, and display Chrome/system pinned shortcuts alongside installed apps in a single uncategorized text-only launcher list—without regressing runtime or startup performance.

This plan keeps IndexedDB on both APK and web/PWA, adds rotated atomic SHA-256-verified native snapshots on Android (`<filesDir>/rutinitas_backups/`) backed by Android Auto Backup and device-to-device transfer, and unifies manual Download/Upload with the new full backup envelope (no backward compatibility required for legacy export JSON). It preserves the existing "Reset Aktivitas Hari Ini" button as the only reset control in the UI while wiring `archiveBeforeReset()` into `RESET_ENGINE_STATE` and safety archiving into pre-import overwrites.

For the launcher, regular launchable apps and pinned shortcuts (such as Chrome "Add to Home screen" shortcuts) are merged into one flat, uncategorized alphabetical list (favorites pinned at top), keeping rows strictly text-only and cached off the main thread via `LauncherApps.Callback` + `packageChangeReceiver`.


[Types]
- **Unified Backup Envelope (`envelopeVersion: 1`, `schemaVersion: 10`):**
  `{ "format": "rutinitas_backup", "envelopeVersion": 1, "schemaVersion": 10, "appVersion": "1.2", "savedAt": "<ISO-8601 UTC>", "sha256": "<64-char-hex>", "stores": { "appState": {...}, "quranPrefs": {...}, "nativePrefs": { "favoriteItems": [], "lockScreenSurfaceEnabled": false, "notificationSurfaceEnabled": true } } }`
- **Checksum canonicalization:** SHA-256 computed over exact UTF-8 bytes of the raw `"stores"` object slice (`extractRawJsonObjectField(json, "stores")`) with zero double-escaping.
- **Native Snapshot Metadata (`getNativeBackupMeta()`):** `{ exists, fileUsed, savedAt, envelopeVersion, schemaVersion, appVersion, sizeBytes, resetActive, lastError }`.
- **Save Status Strings:** `"queued"`, `"rejected:empty"`, `"rejected:invalid_json"`, `"rejected:too_large"`, `"rejected:schema"`, `"rejected:degraded_state"`.
- **Unified Launcher Item:** `{ id, kind: "app" | "shortcut", label, pkg, shortcutId?, userSerial? }`.

[Files]
- New: `app/src/main/java/com/rutinitas/hafiz/backup/NativeBackupManager.java`
- Modify: `app/src/main/AndroidManifest.xml`
- Modify: `app/src/main/res/xml/backup_rules.xml`
- Modify: `app/src/main/res/xml/data_extraction_rules.xml`
- Modify: `app/src/main/java/com/rutinitas/hafiz/MainActivity.java`
- Modify: `app/src/main/java/com/rutinitas/hafiz/bridge/RutinitasJsBridge.java`
- Modify: `app/src/main/assetsSource/src/state/schema.js`
- Modify: `app/src/main/assetsSource/src/state/persistence.js`
- Modify: `app/src/main/assetsSource/src/state/store.js`
- Modify: `app/src/main/assetsSource/src/ui/quran-reader.js`
- Modify: `app/src/main/assetsSource/src/ui/settings-drawer.js`
- Modify: `app/src/main/assetsSource/src/ui/home-renderer.js`
- Modify: `app/src/main/assetsSource/src/i18n/index.js`
- Modify: `app/src/main/assetsSource/src/i18n/en.js`
- Modify: `app/src/main/assetsSource/src/ui/help-manual.js`
- Modify: `app/src/main/assetsSource/src/i18n/help-en.js`
- Modify: `app/src/main/assetsSource/src/main.js`
- Modify: `app/src/main/assetsSource/Rutinitas_test.js`

[Functions]
- `NativeBackupManager`: `saveSnapshotAsync`, `loadBestSnapshot`, `getMetadataJson`, `archiveBeforeReset`, `archiveSnapshotForImport`, `shutdownGracefully`, `extractRawJsonObjectField`, `sha256Hex`, `writeAtomic`, `isDegradedOverwriteLocked`.
- `MainActivity`: `getAppVersionName`, `onStop`, `handlePinShortcutIntent`, `queryPinnedShortcutsUncached`, `launchShortcut`, `unpinShortcut`, `writeExportToUriAsync`, `stagePendingBackupAsync`.
- `RutinitasJsBridge`: `saveNativeBackup`, `loadNativeBackup`, `getNativeBackupMeta`, `archiveBeforeReset`, `archiveSnapshotForImport`, `launchShortcut`, `unpinShortcut`.
- `schema.js`: `sha256Hex`, `extractRawJsonObjectField`, `buildFullBackupEnvelope`, `verifyAndParseFullBackupEnvelope`.
- `persistence.js`: `runStartupRecoveryGate`, `scheduleNativeBackup`, `flushPendingNativeBackup`, `buildCurrentStoresPayload`, `applyRestoredStores`, `archiveBackupBeforeReset`, `archiveBackupBeforeImport`, `getNativeBackupStatusMeta`.
- `quran-reader.js`: `replaceQuranPrefs`.
- `main.js`: `window.__onAndroidFlushBackup`, `window.__onAndroidExportResult`, unified app+shortcut launcher handlers.

[Classes]
- New: `com.rutinitas.hafiz.backup.NativeBackupManager`
- Modified: `com.rutinitas.hafiz.MainActivity`, `com.rutinitas.hafiz.bridge.RutinitasJsBridge`

[Dependencies]
- Zero new dependencies (pure Android SDK API 24+ and pure JS).

[Testing]
- Build: `cd app/src/main/assetsSource && node esbuild.mjs --minify`
- JS Tests: `cd app/src/main/assetsSource && node Rutinitas_test.js ../assets/Rutinitas.html`
- Android Compile: `./gradlew compileDebugJavaWithR8` (fallback: `./gradlew compileDebugSources`)
- Manual `adb` verification against `com.rutinitas.hafiz.debug` / `com.rutinitas.hafiz`: rotation & size, corrupted `latest` fallback to `prev`, WebView-only wipe recovery, `bmgr backupnow` + uninstall/reinstall recovery, reset marker + `snapshot_pre_reset.json`, Chrome pinned shortcut acceptance & display, non-APK web/PWA sanity check.

[Implementation Order]
1. Android Auto Backup config (`AndroidManifest.xml`, `backup_rules.xml`, `data_extraction_rules.xml`).
2. `NativeBackupManager.java`.
3. `MainActivity.java` and `RutinitasJsBridge.java` (backup hooks, `onStop`, async SAF export, `LauncherApps` pinned shortcuts).
4. `src/state/schema.js` (unified envelope + SHA-256 + raw slice extraction).
5. `src/state/persistence.js`, `src/state/store.js`, `src/ui/quran-reader.js` (startup recovery gate, debounced dirty-checked mirror, restore/reset hooks).
6. UI copy cleanup & i18n (`settings-drawer.js`, `home-renderer.js`, `i18n/index.js`, `i18n/en.js`, `help-manual.js`, `help-en.js`).
7. `src/main.js` (startup gate, flush/export callbacks, unified export/import, unified flat app+shortcut launcher).
8. Rebuild `Rutinitas.html` via esbuild and update/add tests in `Rutinitas_test.js`.
9. User runs verification commands per AGENTS.md.
