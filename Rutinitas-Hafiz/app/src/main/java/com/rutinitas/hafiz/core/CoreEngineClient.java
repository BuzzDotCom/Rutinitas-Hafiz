package com.rutinitas.hafiz.core;

import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import com.rutinitas.hafiz.TimerAlarmReceiver;
import com.rutinitas.hafiz.backup.NativeBackupManager;
import com.whl.quickjs.android.QuickJSLoader;
import com.whl.quickjs.wrapper.QuickJSContext;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.AtomicMoveNotSupportedException;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Single-thread QuickJS host wrapper for {@code assets/core.js} (RutinitasCore).
 *
 * Threading contract: the {@link QuickJSContext} instance is created, accessed,
 * and destroyed exclusively on the {@code rutinitas-core-js} executor thread.
 * All public async methods marshal results back onto the main looper.
 */
public final class CoreEngineClient {
    private static final String TAG = "CoreEngineClient";
    private static final String CORE_ASSET_PATH = "core.js";
    private static final String STATE_FILE_NAME = "rutinitas_core_state_v10.json";
    private static final String STATE_TMP_FILE_NAME = "rutinitas_core_state_v10.json.tmp";
    private static final String PREFS_NAME = "rutinitas_core_meta";
    private static final String KEY_SCHEMA_VERSION = "schema_version";
    private static final String KEY_UPDATED_AT = "updated_at_ms";
    private static final long BACKUP_DEBOUNCE_MS = 1500L;
    private static final int MAX_CORE_JS_BYTES = 4 * 1024 * 1024;
    private static final int MAX_STATE_BYTES = 5 * 1024 * 1024;

    public interface Callback<T> {
        void onResult(T result);
    }

    public interface SurfaceSyncListener {
        void onLockScreenUpdate(String title, String text, int remainingSeconds, boolean isActive, boolean hasCountdown);
        void onLanguageChanged(String lang);
        void onThemePreferenceChanged(String pref);
    }

    public static final class DispatchResult {
        public final String stateJson;
        public final boolean changed;
        public final String[] dirtyPanels;

        public DispatchResult(String stateJson, boolean changed, String[] dirtyPanels) {
            this.stateJson = stateJson;
            this.changed = changed;
            this.dirtyPanels = dirtyPanels == null ? new String[0] : dirtyPanels;
        }
    }

    public static final class RolloverResult {
        public final String stateJson;
        public final boolean rolledOver;

        public RolloverResult(String stateJson, boolean rolledOver) {
            this.stateJson = stateJson;
            this.rolledOver = rolledOver;
        }
    }

    public static final class SelfCheckResult {
        public final boolean ok;
        public final String message;
        public final String sampleHomeJson;

        public SelfCheckResult(boolean ok, String message, String sampleHomeJson) {
            this.ok = ok;
            this.message = message;
            this.sampleHomeJson = sampleHomeJson;
        }
    }

    private final Context appContext;
    private final NativeBackupManager backupManager;
    private final String appVersion;
    private final File stateFile;
    private final File stateTmpFile;
    private final SharedPreferences metaPrefs;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final ExecutorService jsExecutor = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "rutinitas-core-js");
        t.setDaemon(false);
        return t;
    });
    private final AtomicBoolean closed = new AtomicBoolean(false);
    private final Set<String> syncedAlarmKeys = new HashSet<>();

    // Owned exclusively by jsExecutor thread:
    private QuickJSContext qjsContext;
    private boolean initialized = false;
    private String currentStateJson = null;
    private String lastAlarmStateLang = null;
    private Boolean lastAlarmEnabled = null;

    private volatile SurfaceSyncListener surfaceSyncListener;
    private volatile Runnable pendingBackupRunnable;

    public CoreEngineClient(Context context, NativeBackupManager backupManager, String appVersion) {
        this.appContext = context.getApplicationContext();
        this.backupManager = backupManager;
        this.appVersion = (appVersion == null || appVersion.trim().isEmpty()) ? "1.3.2" : appVersion.trim();
        File filesDir = this.appContext.getFilesDir();
        this.stateFile = new File(filesDir, STATE_FILE_NAME);
        this.stateTmpFile = new File(filesDir, STATE_TMP_FILE_NAME);
        this.metaPrefs = this.appContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public void setSurfaceSyncListener(SurfaceSyncListener listener) {
        this.surfaceSyncListener = listener;
    }

    public static int currentTzOffsetMins(long nowMs) {
        return TimeZone.getDefault().getOffset(nowMs) / 60000;
    }

    private static String nowIsoUtc(long nowMs) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
        sdf.setTimeZone(TimeZone.getTimeZone("UTC"));
        return sdf.format(new Date(nowMs));
    }

    private void postResult(Runnable task) {
        if (this.closed.get()) {
            return;
        }
        this.mainHandler.post(task);
    }

    private void submitOnJsThread(Runnable task) {
        if (this.closed.get()) {
            return;
        }
        try {
            this.jsExecutor.execute(() -> {
                if (this.closed.get()) {
                    return;
                }
                task.run();
            });
        } catch (Exception e) {
            Log.w(TAG, "Failed submitting JS task", e);
        }
    }

    /**
     * Must only be called on {@code jsExecutor}.
     */
    private void ensureInitializedLocked() {
        if (this.initialized && this.qjsContext != null) {
            return;
        }
        QuickJSLoader.init();
        QuickJSContext ctx = QuickJSContext.create();
        try {
            String coreJs = readAssetUtf8(CORE_ASSET_PATH, MAX_CORE_JS_BYTES);
            ctx.evaluate(coreJs);
            Object present = ctx.evaluate("typeof globalThis.RutinitasCore === 'object'");
            if (!Boolean.TRUE.equals(present)) {
                throw new IllegalStateException("globalThis.RutinitasCore missing after evaluating core.js");
            }
            this.qjsContext = ctx;
            this.initialized = true;
            this.currentStateJson = loadInitialStateLocked();
            syncNativeSurfacesLocked(this.currentStateJson, parseStateObjectSafe(this.currentStateJson), System.currentTimeMillis());
        } catch (RuntimeException e) {
            try {
                ctx.destroy();
            } catch (Exception ignored) {
            }
            throw e;
        } catch (Exception e) {
            try {
                ctx.destroy();
            } catch (Exception ignored) {
            }
            throw new IllegalStateException("Failed initializing QuickJS core engine", e);
        }
    }

    private String loadInitialStateLocked() {
        long nowMs = System.currentTimeMillis();
        int tzMins = currentTzOffsetMins(nowMs);
        String rawAppState = readLocalStateFile();
        if (rawAppState == null || rawAppState.trim().isEmpty()) {
            if (this.backupManager != null) {
                String envRaw = this.backupManager.loadBestSnapshot();
                if (envRaw != null && !envRaw.isEmpty()) {
                    String rawStores = NativeBackupManager.extractRawJsonObjectField(envRaw, "stores");
                    if (rawStores != null) {
                        rawAppState = NativeBackupManager.extractRawJsonObjectField(rawStores, "appState");
                    }
                }
            }
        }
        if (rawAppState != null && !rawAppState.trim().isEmpty()) {
            String expr = "globalThis.RutinitasCore.hydrateState("
                    + JSONObject.quote(rawAppState) + "," + nowMs + "," + tzMins + ")";
            return evalStringLocked(expr);
        }
        String defExpr = "globalThis.RutinitasCore.createDefaultState(" + nowMs + "," + tzMins + ")";
        String defJson = evalStringLocked(defExpr);
        persistLocalStateAtomicLocked(defJson, parseStateObjectSafe(defJson));
        return defJson;
    }

    private String evalStringLocked(String jsExpr) {
        Object res = this.qjsContext.evaluate(jsExpr);
        return res == null ? "" : String.valueOf(res);
    }

    private String readAssetUtf8(String assetPath, int maxBytes) throws IOException {
        try (InputStream is = this.appContext.getAssets().open(assetPath);
             ByteArrayOutputStream bos = new ByteArrayOutputStream(262144)) {
            byte[] buf = new byte[16384];
            int n;
            int total = 0;
            while ((n = is.read(buf)) >= 0) {
                total += n;
                if (total > maxBytes) {
                    throw new IOException("Asset exceeds size limit: " + assetPath);
                }
                bos.write(buf, 0, n);
            }
            return bos.toString("UTF-8");
        }
    }

    private String readLocalStateFile() {
        if (!this.stateFile.isFile() || this.stateFile.length() <= 0 || this.stateFile.length() > MAX_STATE_BYTES) {
            return null;
        }
        try (FileInputStream fis = new FileInputStream(this.stateFile);
             ByteArrayOutputStream bos = new ByteArrayOutputStream((int) this.stateFile.length())) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) >= 0) {
                bos.write(buf, 0, n);
            }
            return bos.toString("UTF-8");
        } catch (Exception e) {
            Log.w(TAG, "Failed reading local state file", e);
            return null;
        }
    }

    private static JSONObject parseStateObjectSafe(String stateJson) {
        if (stateJson == null || stateJson.isEmpty()) {
            return null;
        }
        try {
            return new JSONObject(stateJson);
        } catch (JSONException ignored) {
            return null;
        }
    }

    private void persistLocalStateAtomicLocked(String stateJson, JSONObject parsedState) {
        if (stateJson == null || stateJson.isEmpty()) {
            return;
        }
        byte[] bytes = stateJson.getBytes(StandardCharsets.UTF_8);
        if (bytes.length > MAX_STATE_BYTES) {
            Log.w(TAG, "Refusing to persist state exceeding max size");
            return;
        }
        try {
            try (FileOutputStream fos = new FileOutputStream(this.stateTmpFile)) {
                fos.write(bytes);
                fos.flush();
                fos.getFD().sync();
            }
            boolean moved = false;
            if (Build.VERSION.SDK_INT >= 26) {
                try {
                    Files.move(this.stateTmpFile.toPath(), this.stateFile.toPath(),
                            StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
                    moved = true;
                } catch (AtomicMoveNotSupportedException ignored) {
                    Files.move(this.stateTmpFile.toPath(), this.stateFile.toPath(),
                            StandardCopyOption.REPLACE_EXISTING);
                    moved = true;
                } catch (Exception ignored) {
                }
            }
            if (!moved && !this.stateTmpFile.renameTo(this.stateFile)) {
                if (this.stateFile.exists()) {
                    this.stateFile.delete();
                }
                if (!this.stateTmpFile.renameTo(this.stateFile)) {
                    throw new IOException("Atomic rename failed for " + STATE_FILE_NAME);
                }
            }
            long updatedAt = 0L;
            int schemaVersion = NativeBackupManager.SUPPORTED_SCHEMA_VERSION;
            if (parsedState != null) {
                updatedAt = parsedState.optLong("updatedAt", 0L);
                schemaVersion = parsedState.optInt("schemaVersion", NativeBackupManager.SUPPORTED_SCHEMA_VERSION);
            }
            this.metaPrefs.edit()
                    .putInt(KEY_SCHEMA_VERSION, schemaVersion)
                    .putLong(KEY_UPDATED_AT, updatedAt)
                    .apply();
        } catch (Exception e) {
            Log.e(TAG, "Failed persisting local core state", e);
            if (this.stateTmpFile.exists()) {
                this.stateTmpFile.delete();
            }
        }
    }

    private void scheduleDebouncedBackupLocked(String stateJson) {
        if (this.backupManager == null || stateJson == null || stateJson.isEmpty()) {
            return;
        }
        final Runnable prev = this.pendingBackupRunnable;
        if (prev != null) {
            this.mainHandler.removeCallbacks(prev);
        }
        final String snapshotState = stateJson;
        final Runnable next = () -> submitOnJsThread(() -> {
            this.pendingBackupRunnable = null;
            flushBackupLocked(snapshotState, System.currentTimeMillis());
        });
        this.pendingBackupRunnable = next;
        this.mainHandler.postDelayed(next, BACKUP_DEBOUNCE_MS);
    }

    private void flushBackupLocked(String stateJson, long nowMs) {
        if (this.backupManager == null || stateJson == null || stateJson.isEmpty()) {
            return;
        }
        String storesJson = "{\"appState\":" + stateJson + "}";
        this.backupManager.saveSnapshotAsync(storesJson, nowIsoUtc(nowMs));
    }

    /**
     * Syncs native timer alarms via {@link TimerAlarmReceiver} and ongoing notification /
     * surface preferences via {@link SurfaceSyncListener}. Must only run on {@code jsExecutor}.
     */
    private void syncNativeSurfacesLocked(String stateJson, JSONObject state, long nowMs) {
        if (stateJson == null || stateJson.isEmpty() || state == null) {
            return;
        }
        try {
            String lang = "en".equals(state.optString("language", "id")) ? "en" : "id";
            boolean alarmEnabled = state.optBoolean("timerAlarmEnabled", true);

            if (this.lastAlarmEnabled == null || this.lastAlarmEnabled != alarmEnabled) {
                this.lastAlarmEnabled = alarmEnabled;
                TimerAlarmReceiver.setTimerAlarmEnabled(this.appContext, alarmEnabled);
                if (!alarmEnabled) {
                    TimerAlarmReceiver.cancelAllTimerAlarms(this.appContext);
                    this.syncedAlarmKeys.clear();
                }
            }

            if (alarmEnabled) {
                JSONObject timers = state.optJSONObject("blockTimers");
                Set<String> keepKeys = new HashSet<>();
                if (timers != null) {
                    String title = "en".equals(lang) ? "Timer Finished" : "Timer Selesai";
                    String body = "en".equals(lang) ? "Activity time has ended." : "Waktu aktivitas telah berakhir.";
                    Iterator<String> keys = timers.keys();
                    while (keys.hasNext()) {
                        String key = keys.next();
                        JSONObject rec = timers.optJSONObject(key);
                        if (rec == null || rec.optBoolean("alarmFired", false)) {
                            continue;
                        }
                        long startedAtMs = rec.optLong("startedAtMs", 0L);
                        long durSecs = rec.optLong("durSecs", 0L);
                        long triggerAtMs = startedAtMs + (durSecs * 1000L);
                        if (startedAtMs > 0L && triggerAtMs > nowMs) {
                            keepKeys.add(key);
                            this.syncedAlarmKeys.add(key);
                            TimerAlarmReceiver.scheduleTimerAlarm(this.appContext, key, triggerAtMs, startedAtMs, title, body);
                        }
                    }
                }
                Iterator<String> prevIt = this.syncedAlarmKeys.iterator();
                while (prevIt.hasNext()) {
                    String prevKey = prevIt.next();
                    if (!keepKeys.contains(prevKey)) {
                        TimerAlarmReceiver.cancelTimerAlarm(this.appContext, prevKey);
                        prevIt.remove();
                    }
                }
            }

            SurfaceSyncListener listener = this.surfaceSyncListener;
            if (listener != null) {
                if (!lang.equals(this.lastAlarmStateLang)) {
                    this.lastAlarmStateLang = lang;
                    final String safeLang = lang;
                    postResult(() -> listener.onLanguageChanged(safeLang));
                }
                final String themePref = state.optString("themePreference", "system");
                int tzMins = currentTzOffsetMins(nowMs);
                String homeExpr = "JSON.stringify(globalThis.RutinitasCore.selectHomeViewModel("
                        + JSONObject.quote(stateJson) + ",'{}'," + nowMs + "," + tzMins + ").lockScreen)";
                String lsRaw = evalStringLocked(homeExpr);
                if (lsRaw != null && !lsRaw.isEmpty()) {
                    JSONObject ls = new JSONObject(lsRaw);
                    final String lsTitle = ls.optString("lockScreenTitle", "Rutinitas Hafiz");
                    final String lsText = ls.optString("lockScreenText", "");
                    final int lsSecs = Math.max(0, ls.optInt("lockScreenSeconds", 0));
                    final boolean lsActive = ls.optBoolean("isLockScreenActive", false);
                    final boolean lsRunning = ls.optBoolean("lockScreenTimerRunning", false);
                    postResult(() -> {
                        listener.onThemePreferenceChanged(themePref);
                        listener.onLockScreenUpdate(lsTitle, lsText, lsSecs, lsActive, lsRunning);
                    });
                }
            }
        } catch (Exception e) {
            Log.w(TAG, "Surface sync skipped", e);
        }
    }

    public void warmupAsync(Callback<Boolean> callback) {
        submitOnJsThread(() -> {
            boolean ok = false;
            try {
                ensureInitializedLocked();
                ok = true;
            } catch (Exception e) {
                Log.e(TAG, "QuickJS warmup failed", e);
            }
            final boolean result = ok;
            if (callback != null) {
                postResult(() -> callback.onResult(result));
            }
        });
    }

    public void getStateJson(Callback<String> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            final String out = this.currentStateJson;
            if (callback != null) {
                postResult(() -> callback.onResult(out));
            }
        });
    }

    public void bootRollover(Callback<RolloverResult> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            long nowMs = System.currentTimeMillis();
            int tzMins = currentTzOffsetMins(nowMs);
            String expr = "JSON.stringify(globalThis.RutinitasCore.bootRollover("
                    + JSONObject.quote(this.currentStateJson) + "," + nowMs + "," + tzMins + "))";
            try {
                JSONObject res = new JSONObject(evalStringLocked(expr));
                String nextJson = res.optString("stateJson", this.currentStateJson);
                boolean rolledOver = res.optBoolean("rolledOver", false);
                if (rolledOver) {
                    this.currentStateJson = nextJson;
                    JSONObject parsedState = parseStateObjectSafe(nextJson);
                    persistLocalStateAtomicLocked(nextJson, parsedState);
                    scheduleDebouncedBackupLocked(nextJson);
                    syncNativeSurfacesLocked(nextJson, parsedState, nowMs);
                }
                final RolloverResult out = new RolloverResult(nextJson, rolledOver);
                if (callback != null) {
                    postResult(() -> callback.onResult(out));
                }
            } catch (Exception e) {
                Log.e(TAG, "bootRollover failed", e);
                if (callback != null) {
                    final RolloverResult out = new RolloverResult(this.currentStateJson, false);
                    postResult(() -> callback.onResult(out));
                }
            }
        });
    }

    public void dispatch(String actionJson, Callback<DispatchResult> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            long nowMs = System.currentTimeMillis();
            int tzMins = currentTzOffsetMins(nowMs);
            String expr = "JSON.stringify(globalThis.RutinitasCore.dispatch("
                    + JSONObject.quote(this.currentStateJson) + ","
                    + JSONObject.quote(actionJson == null ? "{}" : actionJson) + ","
                    + nowMs + "," + tzMins + "))";
            try {
                JSONObject res = new JSONObject(evalStringLocked(expr));
                String nextJson = res.optString("stateJson", this.currentStateJson);
                boolean changed = res.optBoolean("changed", false);
                JSONArray panelsArr = res.optJSONArray("dirtyPanels");
                String[] panels = new String[panelsArr == null ? 0 : panelsArr.length()];
                for (int i = 0; i < panels.length; i++) {
                    panels[i] = panelsArr.optString(i, "");
                }
                if (changed) {
                    if (isResetTodayAction(actionJson) && this.backupManager != null) {
                        this.backupManager.archiveBeforeReset();
                    }
                    this.currentStateJson = nextJson;
                    JSONObject parsedState = parseStateObjectSafe(nextJson);
                    persistLocalStateAtomicLocked(nextJson, parsedState);
                    scheduleDebouncedBackupLocked(nextJson);
                    syncNativeSurfacesLocked(nextJson, parsedState, nowMs);
                }
                final DispatchResult out = new DispatchResult(nextJson, changed, panels);
                if (callback != null) {
                    postResult(() -> callback.onResult(out));
                }
            } catch (Exception e) {
                Log.e(TAG, "dispatch failed", e);
                if (callback != null) {
                    final DispatchResult out = new DispatchResult(this.currentStateJson, false, new String[0]);
                    postResult(() -> callback.onResult(out));
                }
            }
        });
    }

    private static boolean isResetTodayAction(String actionJson) {
        if (actionJson == null) {
            return false;
        }
        try {
            String type = new JSONObject(actionJson).optString("type", "");
            return "RESET_ENGINE_STATE".equals(type);
        } catch (JSONException ignored) {
            return false;
        }
    }

    public void getHomeViewModel(String uiCtxJson, Callback<String> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            long nowMs = System.currentTimeMillis();
            int tzMins = currentTzOffsetMins(nowMs);
            String expr = "JSON.stringify(globalThis.RutinitasCore.selectHomeViewModel("
                    + JSONObject.quote(this.currentStateJson) + ","
                    + JSONObject.quote(uiCtxJson == null ? "{}" : uiCtxJson) + ","
                    + nowMs + "," + tzMins + "))";
            final String out = evalStringLocked(expr);
            if (callback != null) {
                postResult(() -> callback.onResult(out));
            }
        });
    }

    public void getScheduleViewModel(int dayOfWeek, String filter, Callback<String> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            long nowMs = System.currentTimeMillis();
            int tzMins = currentTzOffsetMins(nowMs);
            String safeFilter = (filter == null || filter.isEmpty()) ? "all" : filter;
            String expr = "JSON.stringify(globalThis.RutinitasCore.selectScheduleViewModel("
                    + JSONObject.quote(this.currentStateJson) + "," + dayOfWeek + ","
                    + JSONObject.quote(safeFilter) + "," + nowMs + "," + tzMins + "))";
            final String out = evalStringLocked(expr);
            if (callback != null) {
                postResult(() -> callback.onResult(out));
            }
        });
    }

    public void getHifzViewModel(String activeListTab, Callback<String> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            long nowMs = System.currentTimeMillis();
            int tzMins = currentTzOffsetMins(nowMs);
            String safeTab = "manzil".equals(activeListTab) ? "manzil" : "sabqi";
            String expr = "JSON.stringify(globalThis.RutinitasCore.selectHifzViewModel("
                    + JSONObject.quote(this.currentStateJson) + ","
                    + JSONObject.quote(safeTab) + "," + nowMs + "," + tzMins + "))";
            final String out = evalStringLocked(expr);
            if (callback != null) {
                postResult(() -> callback.onResult(out));
            }
        });
    }

    public void getIbadahTodayViewModel(Callback<String> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            long nowMs = System.currentTimeMillis();
            int tzMins = currentTzOffsetMins(nowMs);
            String expr = "JSON.stringify(globalThis.RutinitasCore.selectIbadahTodayViewModel("
                    + JSONObject.quote(this.currentStateJson) + "," + nowMs + "," + tzMins + "))";
            final String out = evalStringLocked(expr);
            if (callback != null) {
                postResult(() -> callback.onResult(out));
            }
        });
    }

    public void getIbadahStatsViewModel(String range, Callback<String> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            long nowMs = System.currentTimeMillis();
            int tzMins = currentTzOffsetMins(nowMs);
            String safeRange = "12m".equals(range) ? "12m" : "30d";
            String expr = "JSON.stringify(globalThis.RutinitasCore.selectIbadahStatsViewModel("
                    + JSONObject.quote(this.currentStateJson) + ","
                    + JSONObject.quote(safeRange) + "," + nowMs + "," + tzMins + "))";
            final String out = evalStringLocked(expr);
            if (callback != null) {
                postResult(() -> callback.onResult(out));
            }
        });
    }

    public void getSystemViewModel(Callback<String> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            long nowMs = System.currentTimeMillis();
            int tzMins = currentTzOffsetMins(nowMs);
            String expr = "JSON.stringify(globalThis.RutinitasCore.selectSystemViewModel("
                    + JSONObject.quote(this.currentStateJson) + "," + nowMs + "," + tzMins + "))";
            final String out = evalStringLocked(expr);
            if (callback != null) {
                postResult(() -> callback.onResult(out));
            }
        });
    }

    public void getQuranTargetHighlight(String uiCtxJson, Callback<String> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            long nowMs = System.currentTimeMillis();
            int tzMins = currentTzOffsetMins(nowMs);
            String expr = "JSON.stringify(globalThis.RutinitasCore.selectQuranTargetHighlight("
                    + JSONObject.quote(this.currentStateJson) + ","
                    + JSONObject.quote(uiCtxJson == null ? "{}" : uiCtxJson) + ","
                    + nowMs + "," + tzMins + "))";
            final String out = evalStringLocked(expr);
            if (callback != null) {
                postResult(() -> callback.onResult(out));
            }
        });
    }

    public void getHelpBooks(String lang, Callback<String> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            String safeLang = "en".equals(lang) ? "en" : "id";
            String expr = "JSON.stringify(globalThis.RutinitasCore.getHelpBooks("
                    + JSONObject.quote(safeLang) + "))";
            final String out = evalStringLocked(expr);
            if (callback != null) {
                postResult(() -> callback.onResult(out));
            }
        });
    }

    public void computePrayerTimes(Callback<String> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            long nowMs = System.currentTimeMillis();
            int tzMins = currentTzOffsetMins(nowMs);
            String expr = "JSON.stringify(globalThis.RutinitasCore.computePrayerTimes("
                    + JSONObject.quote(this.currentStateJson) + "," + nowMs + "," + tzMins + "))";
            final String out = evalStringLocked(expr);
            if (callback != null) {
                postResult(() -> callback.onResult(out));
            }
        });
    }

    public void translate(String lang, String key, String varsJson, Callback<String> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            String safeLang = "en".equals(lang) ? "en" : "id";
            String expr = "String(globalThis.RutinitasCore.t("
                    + JSONObject.quote(safeLang) + ","
                    + JSONObject.quote(key == null ? "" : key) + ","
                    + (varsJson == null || varsJson.isEmpty() ? "null" : JSONObject.quote(varsJson)) + "))";
            final String out = evalStringLocked(expr);
            if (callback != null) {
                postResult(() -> callback.onResult(out));
            }
        });
    }

    public void exportBackup(String extraStoresJson, Callback<String> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            long nowMs = System.currentTimeMillis();
            String savedAtIso = nowIsoUtc(nowMs);
            String storesPayload;
            try {
                JSONObject stores = (extraStoresJson != null && !extraStoresJson.trim().isEmpty())
                        ? new JSONObject(extraStoresJson)
                        : new JSONObject();
                stores.put("appState", new JSONObject(this.currentStateJson));
                storesPayload = stores.toString();
            } catch (Exception e) {
                storesPayload = "{\"appState\":" + this.currentStateJson + "}";
            }
            String expr = "globalThis.RutinitasCore.buildFullBackupEnvelope("
                    + JSONObject.quote(storesPayload) + ","
                    + JSONObject.quote(this.appVersion) + ","
                    + JSONObject.quote(savedAtIso) + ").json";
            final String out = evalStringLocked(expr);
            if (callback != null) {
                postResult(() -> callback.onResult(out));
            }
        });
    }

    public void importBackup(String rawEnvelopeJson, String lang, Callback<String> callback) {
        submitOnJsThread(() -> {
            ensureInitializedLocked();
            long nowMs = System.currentTimeMillis();
            int tzMins = currentTzOffsetMins(nowMs);
            String safeLang = "en".equals(lang) ? "en" : "id";
            String verifyExpr = "JSON.stringify(globalThis.RutinitasCore.verifyAndParseFullBackupEnvelope("
                    + JSONObject.quote(rawEnvelopeJson == null ? "" : rawEnvelopeJson) + ","
                    + JSONObject.quote(safeLang) + "))";
            String rawResult = evalStringLocked(verifyExpr);
            try {
                JSONObject parsed = new JSONObject(rawResult);
                if (parsed.optBoolean("ok", false)) {
                    JSONObject stores = parsed.optJSONObject("stores");
                    JSONObject appState = stores != null ? stores.optJSONObject("appState") : null;
                    if (appState != null) {
                        if (this.backupManager != null) {
                            this.backupManager.archiveSnapshotForImport();
                        }
                        String hydrateExpr = "globalThis.RutinitasCore.hydrateState("
                                + JSONObject.quote(appState.toString()) + "," + nowMs + "," + tzMins + ")";
                        String hydrated = evalStringLocked(hydrateExpr);
                        this.currentStateJson = hydrated;
                        JSONObject parsedState = parseStateObjectSafe(hydrated);
                        persistLocalStateAtomicLocked(hydrated, parsedState);
                        flushBackupLocked(hydrated, nowMs);
                        syncNativeSurfacesLocked(hydrated, parsedState, nowMs);
                    }
                }
            } catch (Exception e) {
                Log.e(TAG, "importBackup failed", e);
            }
            final String out = rawResult;
            if (callback != null) {
                postResult(() -> callback.onResult(out));
            }
        });
    }

    public void flushBackupAsync() {
        submitOnJsThread(() -> {
            if (!this.initialized || this.currentStateJson == null) {
                return;
            }
            final Runnable prev = this.pendingBackupRunnable;
            if (prev != null) {
                this.mainHandler.removeCallbacks(prev);
                this.pendingBackupRunnable = null;
            }
            flushBackupLocked(this.currentStateJson, System.currentTimeMillis());
        });
    }

    /**
     * Debug-only verification that evaluates {@code assets/core.js} inside QuickJS on Android,
     * runs isolated {@code dispatch} + {@code selectHomeViewModel} calls without mutating live
     * user state, and checks the JSON payload matches the Node.js contract.
     */
    public void runDebugSelfCheckAsync(Callback<SelfCheckResult> callback) {
        boolean debuggable = (this.appContext.getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0;
        if (!debuggable) {
            if (callback != null) {
                postResult(() -> callback.onResult(new SelfCheckResult(true, "skipped-release", "")));
            }
            return;
        }
        submitOnJsThread(() -> {
            try {
                ensureInitializedLocked();
                long fixedMs = 1794780000000L; // 2026-11-16T05:00:00+07:00
                int tzWib = 420;
                String s0 = evalStringLocked("globalThis.RutinitasCore.createDefaultState(" + fixedMs + "," + tzWib + ")");
                String d1Raw = evalStringLocked("JSON.stringify(globalThis.RutinitasCore.dispatch("
                        + JSONObject.quote(s0) + ",'{\"type\":\"TOGGLE_HIFZ_MODE\"}'," + fixedMs + "," + tzWib + "))");
                JSONObject d1 = new JSONObject(d1Raw);
                if (!d1.optBoolean("changed", false)) {
                    throw new IllegalStateException("TOGGLE_HIFZ_MODE did not report changed=true");
                }
                String s1 = d1.getString("stateJson");
                String homeRaw = evalStringLocked("JSON.stringify(globalThis.RutinitasCore.selectHomeViewModel("
                        + JSONObject.quote(s1) + ",'{}'," + fixedMs + "," + tzWib + "))");
                JSONObject home = new JSONObject(homeRaw);
                boolean hasKeys = home.has("clockText")
                        && home.has("badge")
                        && home.has("title")
                        && home.has("stepTotalSecs")
                        && home.has("nextTransitionMs")
                        && home.has("footer")
                        && home.has("lockScreen")
                        && home.optBoolean("isHifzActive", false);
                if (!hasKeys) {
                    throw new IllegalStateException("selectHomeViewModel missing expected keys");
                }
                final SelfCheckResult ok = new SelfCheckResult(true, "QuickJS core.js OK (" + home.optString("title") + ")", homeRaw);
                Log.i(TAG, "Self-check PASS: " + ok.message);
                if (callback != null) {
                    postResult(() -> callback.onResult(ok));
                }
            } catch (Exception e) {
                Log.e(TAG, "Self-check FAIL", e);
                final SelfCheckResult fail = new SelfCheckResult(false, e.getMessage() == null ? e.toString() : e.getMessage(), "");
                if (callback != null) {
                    postResult(() -> callback.onResult(fail));
                }
            }
        });
    }

    public void close() {
        if (!this.closed.compareAndSet(false, true)) {
            return;
        }
        final Runnable prev = this.pendingBackupRunnable;
        if (prev != null) {
            this.mainHandler.removeCallbacks(prev);
            this.pendingBackupRunnable = null;
        }
        try {
            this.jsExecutor.execute(() -> {
                if (this.initialized && this.currentStateJson != null) {
                    persistLocalStateAtomicLocked(this.currentStateJson, parseStateObjectSafe(this.currentStateJson));
                    flushBackupLocked(this.currentStateJson, System.currentTimeMillis());
                }
                if (this.qjsContext != null) {
                    try {
                        this.qjsContext.destroy();
                    } catch (Exception e) {
                        Log.w(TAG, "Error destroying QuickJS context", e);
                    }
                    this.qjsContext = null;
                }
                this.initialized = false;
            });
        } catch (Exception ignored) {
        }
        this.jsExecutor.shutdown();
        try {
            if (!this.jsExecutor.awaitTermination(1500L, TimeUnit.MILLISECONDS)) {
                this.jsExecutor.shutdownNow();
            }
        } catch (InterruptedException ignored) {
            this.jsExecutor.shutdownNow();
            Thread.currentThread().interrupt();
        }
    }
}
