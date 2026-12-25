# Implementation Plan — Android WebView Stutter, Lag & Screen Tearing Fix (Pass 1)

## 1. Root-Cause Audit Summary
- **Build & Minification Gap:** `app/src/main/assetsSource/package.json` runs `node esbuild.mjs` without `--minify`, and `app/build.gradle` sets `release { minifyEnabled false }` with no `app/proguard-rules.pro`.
- **Conflicting Device Tiers & CSS Specificity Bug:**
  - `RutinitasWebViewClient.java` (`onPageFinished`) sets `mid-low-device` for `getMemoryClass() <= 256` (most modern devices) and overwrites `low-end-device` computed by `src/main.js`.
  - `modals-nav.css` (`html.mid-low-device *` / `html.low-end-device *`, specificity `0,1,1`) is defeated by `html.mid-low-device .is-view-entering*` / `html.low-end-device .is-view-entering*` (specificity `0,2,1`, `!important`).
  - `will-change: transform` on `.is-view-entering*` is never cleared on `low-end-device` outside `prefers-reduced-motion`.
- **1-Frame View-Enter Snap & 4-Layer Home Churn:**
  - `triggerViewEnter()` (`src/main.js`) waits until the next `requestAnimationFrame` to add `.is-view-entering*`, causing a `0px -> 18px -> 0px` snap on frame 1/2.
  - `triggerHomeEnter()` animates 4 separate `.shell-*` elements (4 compositor layers, 4 `rAF`s, 4 timers, 4 `animationend` listeners).
- **Nav Pill Clip/Mask & Mid-Flight Transition Hijack:**
  - `#appBottomNav.floating-pill-nav` (`modals-nav.css`) sets `overflow: hidden; border-radius: 9999px;` around `.nav-pill-slider` (`box-shadow` + `will-change: transform`), forcing expensive rounded-rect compositor mask clipping.
  - `pulseNavSliderStretch()` (`src/main.js`) toggles `.is-stretching` (`120ms`) and removes it mid-flight via `setTimeout(..., 95)` back to `250ms` overshoot; both `pointerdown` and `click` fire it.
  - `--nav-active-idx` lives on `#appBottomNav`, invalidating all 6 button subtrees; `.nav-pill-label` (permanently `opacity: 0`) still declares transitions; `.nav-pill-slider` transitions unused `background-color`.
- **Frame-1 Switch Collision, Uncached Queries & Hidden Panel Churn:**
  - `settings.css` keeps `.protocol-cat-panel.hidden` as `display: flex !important; position: absolute; visibility: hidden; overflow: hidden; contain: layout style paint; z-index: -1;`.
  - Uncached `querySelector`/`querySelectorAll` calls run on nav taps in `main.js`, `settings-drawer.js`, and `schedule-editor.js`.
  - `renderHome()` (`home-renderer.js`) has no covered-overlay guard (unlike `renderHeartbeat()`).
  - `tickHeartbeat()` (`main.js`) polls `syncAlarmAudioWarningOnly()` every 1s on `system` tab despite `surfaceChangeReceiver`.
  - `renderLockScreenActivationHint()` (`android-bridge.js`) tears down and rebuilds DOM unconditionally.
  - `syncAndroidSurfacePreferences()` performs 8 synchronous `@JavascriptInterface` calls and is triggered redundantly around `!wasSystemDirty`.
- **Native Threading & App Launcher IME Resize Thrash:**
  - `MainActivity` runs `refreshAudioFeedbackState()` / `refreshSurfacePermissionState()` on the UI thread in `onResume()`, `onWindowFocusChanged(true)`, and `surfaceChangeReceiver`, runs `isLauncherModeEnabled()`/`isDefaultHomeApp()` on the UI thread in `packageChangeReceiver`, and spawns 4 raw `new Thread(...)` instances.
  - `getInstalledAppsJson()` blocks the JavaBridge thread synchronously on cold cache (and races `toggleLauncherModeBtn`).
  - `openAppLauncher()` auto-focuses `#appLauncherSearchInput`, triggering `adjustResize` (`webView.setPadding(...)` + `window.resize` handlers) right before closing and tapping the bottom nav bar.
- **Read-Only Boundary in Pass 1:** `src/ui/quran-reader.js` (`setBottomNavVisualView`, `syncBottomNavPill`, `ensureQuranPickersPopulated`), `src/styles/quran-reader.css`, and `src/data/*` stay untouched in Pass 1.

---

## 2. Phase 0: Lightweight Text-Only Measurement Plan
Temporary `[PHASE-0-PERF-DIAG]` instrumentation (stripped after verification):
- **Boot fingerprint (`[PERF] boot`):** `memoryClass`, `largeMemoryClass`, `isLowRam`, `refreshRateHz`, `deviceMemory`, `hardwareConcurrency`, `dpr`, active `documentElement.className`.
- **Nav tap breakdown (`[PERF] nav`):** `pointerdown` IPC latency (`ms_fb`), `click` -> `applyBottomNavSwitch` breakdown (`ms_toggle`, `ms_sync`, `ms_bridge`, `ms_home`, `ms_enter`), and next 4 `rAF` frame deltas (`raf1..raf4`) + slow frame count.
- **App Launcher breakdown (`[PERF] launcher`):** `open` (`ms_load`, `ms_dom`) and `close` (`ms_close`, `ms_kb`) + `window.resize` events within `600ms`.
- **Device commands (`adb` over Wi-Fi):**
  - `adb shell dumpsys gfxinfo com.rutinitas.hafiz.debug reset` -> reproduce -> `adb shell dumpsys gfxinfo com.rutinitas.hafiz.debug`
  - `adb logcat -d -s chromium:I | grep "\[PERF\]" | tail -n 80`

---

## 3. Pass 1 Architecture & Changes

### A. Nav Pill, View Transitions & Device Tiers (Fancy + Fast Balance)
1. **Home Wrapper (`#homeViewShell`):** Wrap `.shell-header`, `.shell-top-fixed`, `.shell-main-slot`, `.shell-footer` in `<div id="homeViewShell" class="home-view-shell">` (`src/index.html`, `src/styles/home.css`, `src/ui/dom-refs.js`) so Home enters as **1 layer** instead of 4.
2. **Un-clipped Sliding Pill (`modals-nav.css`, `src/main.js`):**
   - Remove `overflow: hidden` from `#appBottomNav.floating-pill-nav`.
   - Remove `.is-stretching`, `--nav-stretch-x`, `pulseNavSliderStretch()`, `setTimeout(..., 95)`, slider `background-color` transition, and hidden `.nav-pill-label` transition.
   - Single uninterrupted GPU `transform` curve on `.nav-pill-slider`:
     - Capable / Browser: `220ms cubic-bezier(0.22, 1.08, 0.36, 1)` + subtle pill shadow.
     - `mid-low-device`: `185ms cubic-bezier(0.22, 1, 0.36, 1)` + lighter shadow.
     - `low-end-device`: `140ms cubic-bezier(0.22, 1, 0.36, 1)` + `box-shadow: none`.
   - Set `transform: translate3d(calc(idx * 100%), 0, 0)` directly on cached `navPillSlider` (keeping `--nav-active-idx` fallback rule in CSS for untouched `quran-reader.js` until Pass 2).
   - Prevent duplicate `pointerdown` + `click` work via `lastVisualNavView`, and coalesce rapid spam taps cleanly.
3. **Zero-Snap View Enter & Honest Tiers:**
   - Apply `.is-view-entering*` synchronously in `triggerViewEnter()` (no 1-frame `rAF` delay); clear classes cleanly on `animationend` / timeout.
   - Fix CSS specificity (`0,2,1` on all tiers):
     - Capable WebView: `160ms` pure `translate3d(±14px, 0, 0)` (no opacity FBO).
     - `mid-low-device`: `130ms` pure `translate3d(±10px, 0, 0)`.
     - `low-end-device`: `animation: none !important; will-change: auto !important;`.
   - Single-source-of-truth tier detection in `src/main.js` consuming `window.__ANDROID_DEVICE_METRICS__` injected by `RutinitasWebViewClient.java` (`low-end-device`: `isLowRam || memoryClass <= 128`; `mid-low-device`: `!lowEnd && memoryClass <= 256`).
   - Remove dead duplicate `.settings-overlay` / `.settings-modal` rules in `src/styles/settings.css`.
4. **Hidden Settings Panels:** Remove `.protocol-cat-panel.hidden` override in `src/styles/settings.css` so `display: none` applies cleanly.

### B. Render Guards, Bridge Coalescing & Native Threading
1. **Covered-Home Guard (`src/ui/home-renderer.js`):** Skip Home DOM writes in `renderHome()` when `#settingsOverlay` or `#quranReader` covers Home, setting `homeRenderDirtyWhileOverlay = true` (still flushing on return) and keeping `updateLockScreen` independent if needed. Remove redundant `languageOnboardingOverlay` check in `home-renderer.js`.
2. **Coalesced Surface Snapshot (`MainActivity.java`, `RutinitasJsBridge.java`, `android-bridge.js`):**
   - Add `getSurfaceStateSnapshotJson()` returning cached fields in 1 bridge call (fallback to individual getters if absent).
   - Fix redundant `!wasSystemDirty` checks in `main.js` & `settings-drawer.js`.
   - Add diff guard to `renderLockScreenActivationHint()`.
   - Remove 1s `syncAlarmAudioWarningOnly()` poll from `tickHeartbeat()`.
3. **DOM Ref Cache (`dom-refs.js`, `settings-drawer.js`, `schedule-editor.js`, `main.js`):** Cache `homeViewShell`, `navPillSlider`, `navPillBtns`, `protocolCatPanels`.
4. **Shared Executor & Non-Blocking App Grid (`MainActivity.java`, `main.js`):**
   - Replace 4 raw `new Thread(...)` calls with shared `ExecutorService bgExecutor` (2 threads, shut down in `onDestroy()`).
   - Offload `refreshAudioFeedbackState()`, `refreshSurfacePermissionState()`, and `packageChangeReceiver` role checks onto `bgExecutor`.
   - Make `getInstalledAppsJson()` non-blocking (return cached JSON or `null` + trigger async refresh + notify `window.__onInstalledAppsReady`).
   - Structure `loadInstalledApps()` / `sortAppLauncherItems()` cleanly for Pass 2 favorites.
   - Remove auto-focus in `openAppLauncher()` and guard `hideSoftKeyboard()` in `closeAppLauncher()` so IME `adjustResize` never fires unnecessarily.

### C. Build & R8 Minification
- `app/src/main/assetsSource/package.json`: update `"build"` and `"test"` to pass `--minify` to `esbuild.mjs` (keep `"build:dev"` unminified).
- `app/build.gradle`: enable `minifyEnabled true` and `shrinkResources true` on `release`.
- `app/proguard-rules.pro`: keep `@JavascriptInterface` (`RutinitasJsBridge`), `MainActivity`, `ScreenWakeService`, `TimerAlarmReceiver`, `ScreenWakeReceiver`.

---

## 4. Exact Files Modified (Pass 1)
- `implementation_plan.md`, `app/proguard-rules.pro`, `app/build.gradle`, `app/src/main/assetsSource/package.json`
- `app/src/main/java/com/rutinitas/hafiz/MainActivity.java`, `bridge/RutinitasJsBridge.java`, `web/RutinitasWebViewClient.java`
- `app/src/main/assetsSource/src/index.html`, `styles/home.css`, `styles/settings.css`, `styles/modals-nav.css`
- `app/src/main/assetsSource/src/ui/dom-refs.js`, `home-renderer.js`, `settings-drawer.js`, `schedule-editor.js`
- `app/src/main/assetsSource/src/platform/android-bridge.js`, `src/main.js`

*Untouched (Read-Only) in Pass 1:* `src/ui/quran-reader.js`, `src/styles/quran-reader.css`, `src/data/*`, `app/src/main/assets/Rutinitas.html` (generated via `node esbuild.mjs --minify`).

---

## 5. Pass 2 Backlog (Deferred)
1. **App Launcher Long-Press Context Menu:** Delegated long-press (`pointerdown` + `500ms` timer + `>10px` move cancel + `contextmenu` guard) on `.app-launcher-item` for **Pin/Unpin Favorite**, **App Info** (`ACTION_APPLICATION_DETAILS_SETTINGS`), and **Uninstall** (`ACTION_DELETE` + `REQUEST_DELETE_PACKAGES`). Store favorites in Android `SharedPreferences` (`routine_surfaces` / `launcher_favorite_pkgs` `StringSet`) so device-local favorites do not pollute JSON backups or bump `schemaVersion`.
2. **Al-Qur'an Reader Internals:** Lazy/virtualized `ensureQuranPickersPopulated()`, offload `parseQuranMushafAsset` off main thread, scope `will-change: transform` in `quran-reader.css` to active gestures, extract `setBottomNavVisualView()`/`syncBottomNavPill()` into shared `src/ui/bottom-nav.js`, and retire `--nav-active-idx`.
3. **Strip Temporary Phase 0 `[PHASE-0-PERF-DIAG]` Logs** once device metrics are confirmed.
