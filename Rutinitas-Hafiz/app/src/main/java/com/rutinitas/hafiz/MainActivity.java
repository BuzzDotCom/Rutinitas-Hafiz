package com.rutinitas.hafiz;

import android.app.Activity;
import androidx.activity.ComponentActivity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.LauncherApps;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.pm.ShortcutInfo;
import android.content.res.Configuration;
import android.graphics.drawable.ColorDrawable;
import android.media.AudioAttributes;
import android.media.AudioDeviceCallback;
import android.media.AudioDeviceInfo;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.SoundPool;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.Looper;
import android.os.UserHandle;
import android.os.UserManager;
import android.provider.Settings;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.GeolocationPermissions;
import android.webkit.ValueCallback;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;
import android.window.OnBackInvokedCallback;
import com.rutinitas.hafiz.R;
import com.rutinitas.hafiz.backup.NativeBackupManager;
import com.rutinitas.hafiz.bridge.RutinitasJsBridge;
import com.rutinitas.hafiz.core.CoreEngineClient;
import com.rutinitas.hafiz.ui.AppDrawerOverlay;
import com.rutinitas.hafiz.ui.compose.ComposeHost;
import com.rutinitas.hafiz.ui.compose.CoreUiController;
import com.rutinitas.hafiz.web.RutinitasAssetLoader;
import com.rutinitas.hafiz.web.RutinitasWebViewClient;
import com.rutinitas.hafiz.web.RutinitasWebChromeClient;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class MainActivity extends ComponentActivity {
    public static final /* synthetic */ int r = 0;
    public static final int COLOR_BG_DARK = 0xFF0F1612;
    public static final int COLOR_BG_LIGHT = 0xFFF5F7F3;
    public static final String PREF_APP_LANGUAGE = "app_language";
    private static final String PREF_PENDING_BACKUP_NAME = "pending_backup_file_name";
    private static final String PENDING_BACKUP_CACHE_FILE = "pending_backup_export.json";
    private static final String HOME_LAUNCHER_ALIAS = "com.rutinitas.hafiz.HomeLauncherAlias";
    private static final String PREF_LAUNCHER_MODE_ENABLED = "launcher_mode_enabled";
    private static final String PREF_LAUNCHER_FAVORITE_PKGS = "launcher_favorite_pkgs";
    public static final boolean USE_NATIVE_UI = true;
    
    private static final int REQ_GPS_PERMISSION = 4108;
    public static volatile boolean isAppInForeground = false;
    public WebView webView;
    public FrameLayout rootContainer;
    private CoreEngineClient coreEngineClient;
    private AppDrawerOverlay nativeAppDrawer;
    private CoreUiController nativeUiController;
    public OnBackInvokedCallback backCallback;
    public boolean isBackCallbackRegistered;
    public ValueCallback filePathCallback;
    public GeolocationPermissions.Callback geoCallback;
    public String geoOrigin;
    public volatile String pendingBackupFileName;
    public volatile String pendingBackupJson;
    public String lockScreenTitle;
    public String lockScreenText;
    public int remainingSeconds;
    public boolean hasCountdown;
    public boolean isLockScreenActive;
    public boolean hasRequestedNotificationPerm;
    public boolean hasRequestedTimerAlarmPerm;
    public String lastNotificationSignature = "";
    public boolean isDarkTheme;
    private boolean hasAppliedNativeTheme;
    private TimerAlarmReceiver timeChangeReceiver;
    private BroadcastReceiver surfaceChangeReceiver;
    private BroadcastReceiver packageChangeReceiver;
    private boolean isPackageChangeReceiverRegistered = false;
    private LauncherApps.Callback launcherAppsCallback;
    private boolean isLauncherAppsCallbackRegistered = false;
    private NativeBackupManager backupManager;
    private AudioManager cachedAudioManager;
    private NotificationManager cachedNotificationManager;
    // [PERF-LAUNCHER-CACHE] Cache PackageManager queries off hot UI/JS bridge paths.
    private final Object installedAppsLock = new Object();
    private volatile String cachedInstalledAppsJson = null;
    private volatile int installedAppsVersion = 1;
    private volatile boolean isAppsRefreshRunning = false;
    private boolean pendingAppsRefresh = false;
    private volatile Boolean cachedDefaultHomeApp = null;
    private volatile Boolean cachedLauncherModeEnabled = null;
    private volatile boolean awaitingHomePickerResult = false;
    private volatile long ignorePkgChangeUntilMs = 0L;
    private Boolean lastAppliedLockScreenEnabled = null;
    // [PERF-AUDIO-CACHE] Cache ringer/DND state refreshed by surfaceChangeReceiver & onResume.
    private volatile boolean cachedRingerNormal = true;
    private volatile boolean cachedDndSilent = false;
    // [PERF-SURFACE-CACHE] Cache Binder-backed permission & audio warning state off the JS bridge hot path.
    private volatile boolean cachedCanPostNotifications = true;
    private volatile boolean cachedTimerAlarmChannelBlocked = false;
    private volatile boolean cachedCanScheduleExactAlarms = true;
    private volatile String cachedAlarmAudioWarning = "";
    private volatile boolean isLauncherRoleRefreshRunning = false;
    private final ExecutorService bgExecutor = Executors.newFixedThreadPool(2, r -> {
        Thread t = new Thread(r, "rutinitas-bg");
        t.setDaemon(true);
        return t;
    });

    private void runBg(Runnable task) {
        if (task == null || isFinishing() || isDestroyed() || this.bgExecutor.isShutdown()) {
            return;
        }
        try {
            this.bgExecutor.execute(task);
        } catch (Exception ignored) {
        }
    }
    private static final int TAP_LEAD_IN_MS = 6;
    private static final int TAP_CORE_DURATION_MS = 30;
    private static final int TAP_TAIL_PAD_MS = 4;
    private static final int TAP_PRIMER_DURATION_MS = 12;
    private static final long TAP_PENDING_MAX_AGE_MS = 400L;
    private static final long TAP_PRIME_DEBOUNCE_MS = 300L;
    // [THREAD-SAFETY-SOUNDPOOL] Guard tapSoundPool/IDs/flags off UI & JavaBridge threads via dedicated HandlerThread.
    private final Object tapSoundLock = new Object();
    private final Object tapHapticLock = new Object();
    private HandlerThread tapAudioThread;
    private volatile Handler tapAudioHandler;
    private SoundPool tapSoundPool;
    private volatile int tapSoundIdPrimary;
    private volatile int tapSoundIdSecondary;
    private volatile int tapSoundIdPrimer;
    private volatile boolean tapSoundLoadedPrimary;
    private volatile boolean tapSoundLoadedSecondary;
    private volatile boolean tapSoundLoadedPrimer;
    private volatile boolean tapSoundLoading;
    private volatile boolean audioStateMayBeStale = false;
    private volatile boolean audioRouteDirty = false;
    private volatile boolean hasBeenPausedForAudio = false;
    private volatile int activeTapSampleRate = 48000;
    private short[] cachedTapPcmPrimary;
    private short[] cachedTapPcmSecondary;
    private int cachedTapPcmSampleRate;
    private AudioTrack fallbackTrackPrimary;
    private AudioTrack fallbackTrackSecondary;
    private int fallbackTrackSampleRate;
    private long lastAudioPrimeMs;
    private AudioDeviceCallback audioDeviceCallback;
    private boolean isAudioDeviceCallbackRegistered;
    private long tapSoundLoadingSinceMs;
    private long lastTapHapticMs;
    private long lastTapSoundMs;
    private int lastTapStreamId;
    private long lastSoundReinitMs;
    private long pendingTapPlayAtMs;
    private boolean pendingTapIsPrimary;
    private float pendingTapVol;
    private int consecutivePlayFailures;

    private AudioManager getCachedAudioManager() {
        if (this.cachedAudioManager == null) {
            this.cachedAudioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        }
        return this.cachedAudioManager;
    }

    private NotificationManager getCachedNotificationManager() {
        if (this.cachedNotificationManager == null) {
            this.cachedNotificationManager = (NotificationManager) getSystemService(NotificationManager.class);
        }
        return this.cachedNotificationManager;
    }

    // [LAUNCHER-READY] Guard against killing Activity when serving as default Home launcher.
    public final boolean isDefaultHomeApp() {
        Boolean cached = this.cachedDefaultHomeApp;
        if (cached != null) {
            return cached;
        }
        boolean result = false;
        try {
            Intent homeIntent = new Intent(Intent.ACTION_MAIN);
            homeIntent.addCategory(Intent.CATEGORY_HOME);
            ResolveInfo res = getPackageManager().resolveActivity(homeIntent, PackageManager.MATCH_DEFAULT_ONLY);
            result = res != null && res.activityInfo != null && getPackageName().equals(res.activityInfo.packageName);
        } catch (Exception ignored) {
            result = false;
        }
        this.cachedDefaultHomeApp = result;
        return result;
    }

    public final boolean isLauncherModeEnabled() {
        Boolean cached = this.cachedLauncherModeEnabled;
        if (cached != null) {
            return cached;
        }
        boolean result;
        try {
            int state = getPackageManager().getComponentEnabledSetting(new ComponentName(this, HOME_LAUNCHER_ALIAS));
            if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) {
                result = true;
            } else if (state == PackageManager.COMPONENT_ENABLED_STATE_DISABLED) {
                result = false;
            } else {
                result = getSurfacePrefs().getBoolean(PREF_LAUNCHER_MODE_ENABLED, false);
            }
        } catch (Exception ignored) {
            result = getSurfacePrefs().getBoolean(PREF_LAUNCHER_MODE_ENABLED, false);
        }
        this.cachedLauncherModeEnabled = result;
        return result;
    }

    private void refreshLauncherRoleStateAsync() {
        synchronized (this.installedAppsLock) {
            if (this.isLauncherRoleRefreshRunning) {
                return;
            }
            this.isLauncherRoleRefreshRunning = true;
        }
        final boolean forceFromPicker = this.awaitingHomePickerResult;
        this.awaitingHomePickerResult = false;
        runBg(() -> {
            try {
                if (isFinishing() || isDestroyed()
                        || (!forceFromPicker && android.os.SystemClock.elapsedRealtime() < this.ignorePkgChangeUntilMs)) {
                    return;
                }
                Boolean prevHome = this.cachedDefaultHomeApp;
                Boolean prevEnabled = this.cachedLauncherModeEnabled;
                boolean nextEnabled;
                try {
                    int state = getPackageManager().getComponentEnabledSetting(new ComponentName(this, HOME_LAUNCHER_ALIAS));
                    if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) {
                        nextEnabled = true;
                    } else if (state == PackageManager.COMPONENT_ENABLED_STATE_DISABLED) {
                        nextEnabled = false;
                    } else {
                        nextEnabled = getSurfacePrefs().getBoolean(PREF_LAUNCHER_MODE_ENABLED, false);
                    }
                } catch (Exception ignored) {
                    nextEnabled = getSurfacePrefs().getBoolean(PREF_LAUNCHER_MODE_ENABLED, false);
                }
                boolean nextHome = false;
                try {
                    Intent homeIntent = new Intent(Intent.ACTION_MAIN);
                    homeIntent.addCategory(Intent.CATEGORY_HOME);
                    ResolveInfo res = getPackageManager().resolveActivity(homeIntent, PackageManager.MATCH_DEFAULT_ONLY);
                    nextHome = res != null && res.activityInfo != null && getPackageName().equals(res.activityInfo.packageName);
                } catch (Exception ignored) {
                    nextHome = false;
                }
                if (forceFromPicker || android.os.SystemClock.elapsedRealtime() >= this.ignorePkgChangeUntilMs) {
                    boolean lostDefaultHome = nextEnabled && !nextHome;
                    if (lostDefaultHome) {
                        this.cachedLauncherModeEnabled = Boolean.FALSE;
                        this.cachedDefaultHomeApp = Boolean.FALSE;
                        getSurfacePrefs().edit().putBoolean(PREF_LAUNCHER_MODE_ENABLED, false).apply();
                        synchronized (this.installedAppsLock) {
                            this.cachedInstalledAppsJson = null;
                            this.installedAppsVersion += 1;
                        }
                        try {
                            getPackageManager().setComponentEnabledSetting(
                                    new ComponentName(this, HOME_LAUNCHER_ALIAS),
                                    PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                                    PackageManager.DONT_KILL_APP
                            );
                        } catch (Exception ignored) {
                        }
                        runOnUiThread(() -> syncPackageChangeReceiver(false));
                        nextEnabled = false;
                    } else {
                        this.cachedLauncherModeEnabled = nextEnabled;
                        this.cachedDefaultHomeApp = nextHome;
                    }
                    boolean becameDefaultHome = nextHome && !Boolean.TRUE.equals(prevHome);
                    boolean changed = lostDefaultHome
                            || !Boolean.valueOf(nextEnabled).equals(prevEnabled)
                            || !Boolean.valueOf(nextHome).equals(prevHome);
                    if (becameDefaultHome) {
                        invalidateInstalledAppsAndRefreshAsync();
                    }
                    if (changed && isAppInForeground) {
                        runOnUiThread(() -> {
                            if (!isFinishing() && !isDestroyed()) {
                                if (this.nativeUiController != null) {
                                    this.nativeUiController.refreshSurfaceState();
                                }
                                if (this.webView != null) {
                                    this.webView.evaluateJavascript("if(window.__onAndroidSurfaceCheck)window.__onAndroidSurfaceCheck();", null);
                                }
                            }
                        });
                    }
                }
            } finally {
                synchronized (this.installedAppsLock) {
                    this.isLauncherRoleRefreshRunning = false;
                }
            }
        });
    }

    public final void setLauncherModeEnabled(boolean enabled) {
        this.cachedLauncherModeEnabled = enabled;
        this.cachedDefaultHomeApp = enabled ? null : Boolean.FALSE;
        this.ignorePkgChangeUntilMs = android.os.SystemClock.elapsedRealtime() + 2500L;
        getSurfacePrefs().edit().putBoolean(PREF_LAUNCHER_MODE_ENABLED, enabled).apply();
        if (!enabled) {
            this.awaitingHomePickerResult = false;
            synchronized (this.installedAppsLock) {
                this.cachedInstalledAppsJson = null;
                this.installedAppsVersion += 1;
            }
        }
        runOnUiThread(() -> syncPackageChangeReceiver(enabled));
        // Apply component state on the caller (JavaBridge) thread so Home settings sees the alias immediately.
        try {
            getPackageManager().setComponentEnabledSetting(
                    new ComponentName(this, HOME_LAUNCHER_ALIAS),
                    enabled ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED : PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                    PackageManager.DONT_KILL_APP
            );
        } catch (Exception ignored) {
        }
    }

    public final void openHomeLauncherSettings() {
        String[] actions = Build.VERSION.SDK_INT >= 24
                ? new String[]{Settings.ACTION_HOME_SETTINGS, Settings.ACTION_MANAGE_DEFAULT_APPS_SETTINGS, Settings.ACTION_SETTINGS}
                : new String[]{Settings.ACTION_HOME_SETTINGS, Settings.ACTION_SETTINGS};
        for (String action : actions) {
            try {
                this.awaitingHomePickerResult = true;
                startActivity(new Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return;
            } catch (ActivityNotFoundException ignored) {
            }
        }
        showUiToast(
                pickText(this, "Setelan layar utama tidak tersedia.", "Home screen settings are unavailable."),
                true
        );
    }

    public final NativeBackupManager getBackupManager() {
        if (this.backupManager == null) {
            this.backupManager = new NativeBackupManager(this, getAppVersionName());
        }
        return this.backupManager;
    }

    public final CoreEngineClient getCoreEngineClient() {
        if (this.coreEngineClient == null) {
            this.coreEngineClient = new CoreEngineClient(this, getBackupManager(), getAppVersionName());
            if (USE_NATIVE_UI) {
                this.coreEngineClient.setSurfaceSyncListener(new CoreEngineClient.SurfaceSyncListener() {
                    @Override
                    public void onLockScreenUpdate(String title, String text, int secs, boolean isActive, boolean hasCountdownNow) {
                        MainActivity.this.isLockScreenActive = isActive;
                        if (isActive) {
                            MainActivity.this.lockScreenTitle = title;
                            MainActivity.this.lockScreenText = text;
                            MainActivity.this.remainingSeconds = Math.max(0, secs);
                            MainActivity.this.hasCountdown = hasCountdownNow;
                            if (getSurfacePrefs().getBoolean("notification_enabled", true)
                                    && (Build.VERSION.SDK_INT < 33 || checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED)) {
                                updateOngoingNotification();
                                return;
                            }
                        }
                        NotificationManager nm = getCachedNotificationManager();
                        if (nm != null) {
                            nm.cancel(2401);
                        }
                        MainActivity.this.lastNotificationSignature = "";
                    }

                    @Override
                    public void onLanguageChanged(String lang) {
                        String safeLang = "en".equals(lang) ? "en" : "id";
                        getSurfacePrefs().edit().putString(PREF_APP_LANGUAGE, safeLang).apply();
                        ensureOngoingNotificationChannel();
                        TimerAlarmReceiver.ensureTimerAlarmChannel(MainActivity.this);
                        if (MainActivity.this.nativeAppDrawer != null) {
                            MainActivity.this.nativeAppDrawer.applyLanguage("en".equals(safeLang));
                        }
                    }

                    @Override
                    public void onThemePreferenceChanged(String pref) {
                        String safePref = ("dark".equals(pref) || "light".equals(pref) || "system".equals(pref)) ? pref : "system";
                        getSurfacePrefs().edit().putString("theme_preference", safePref).apply();
                        boolean dark = resolveInitialDarkTheme();
                        applyNativeTheme(dark);
                    }
                });
            }
        }
        return this.coreEngineClient;
    }

    public final String getCurrentTapFeedbackMode() {
        if (this.nativeUiController != null) {
            return this.nativeUiController.getTapFeedbackMode();
        }
        return getSurfacePrefs().getString("tap_feedback_mode", "haptic");
    }

    public final void showUiToast(String message, boolean isLong) {
        if (message == null || message.trim().isEmpty()) {
            return;
        }
        if (USE_NATIVE_UI && this.nativeUiController != null) {
            runOnUiThread(() -> {
                if (this.nativeUiController != null && !isFinishing() && !isDestroyed()) {
                    this.nativeUiController.showToast(message);
                }
            });
            return;
        }
        runOnUiThread(() -> {
            if (!isFinishing() && !isDestroyed()) {
                Toast.makeText(this, message, isLong ? Toast.LENGTH_LONG : Toast.LENGTH_SHORT).show();
            }
        });
    }

    public final void detectGpsLocationForNativeUi() {
        if (Build.VERSION.SDK_INT >= 23) {
            boolean fine = checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == PackageManager.PERMISSION_GRANTED;
            boolean coarse = checkSelfPermission("android.permission.ACCESS_COARSE_LOCATION") == PackageManager.PERMISSION_GRANTED;
            if (!fine && !coarse) {
                requestPermissions(
                        new String[]{"android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION"},
                        REQ_GPS_PERMISSION
                );
                return;
            }
        }
        final android.location.LocationManager lm = (android.location.LocationManager) getSystemService(Context.LOCATION_SERVICE);
        if (lm == null) {
            showUiToast(pickText(this, "Layanan lokasi tidak tersedia.", "Location service is unavailable."), true);
            return;
        }
        try {
            android.location.Location best = null;
            for (String provider : new String[]{
                    android.location.LocationManager.GPS_PROVIDER,
                    android.location.LocationManager.NETWORK_PROVIDER,
                    android.location.LocationManager.PASSIVE_PROVIDER
            }) {
                try {
                    android.location.Location loc = lm.getLastKnownLocation(provider);
                    if (loc != null && (best == null || loc.getTime() > best.getTime())) {
                        best = loc;
                    }
                } catch (SecurityException | IllegalArgumentException ignored) {
                }
            }
            if (best != null) {
                applyDetectedLocation(best);
                return;
            }
            showUiToast(pickText(this, "Mendeteksi lokasi GPS…", "Detecting GPS location…"), false);
            String reqProvider = lm.isProviderEnabled(android.location.LocationManager.NETWORK_PROVIDER)
                    ? android.location.LocationManager.NETWORK_PROVIDER
                    : android.location.LocationManager.GPS_PROVIDER;
            if (Build.VERSION.SDK_INT >= 30) {
                lm.getCurrentLocation(reqProvider, null, getMainExecutor(), loc -> {
                    if (loc != null) {
                        applyDetectedLocation(loc);
                    } else {
                        showUiToast(
                                pickText(this, "Lokasi GPS belum tersedia. Coba isi koordinat manual.", "GPS location unavailable. Try manual coordinates."),
                                true
                        );
                    }
                });
            } else {
                lm.requestSingleUpdate(reqProvider, new android.location.LocationListener() {
                    @Override
                    public void onLocationChanged(android.location.Location loc) {
                        if (loc != null) {
                            applyDetectedLocation(loc);
                        }
                    }
                    @Override public void onStatusChanged(String p, int s, Bundle b) {}
                    @Override public void onProviderEnabled(String p) {}
                    @Override public void onProviderDisabled(String p) {}
                }, Looper.getMainLooper());
            }
        } catch (SecurityException ignored) {
            showUiToast(pickText(this, "Izin lokasi ditolak.", "Location permission denied."), true);
        } catch (Exception ignored) {
            showUiToast(pickText(this, "Gagal mendeteksi lokasi GPS.", "Failed to detect GPS location."), true);
        }
    }

    private void applyDetectedLocation(android.location.Location loc) {
        final double lat = Math.round(loc.getLatitude() * 10000.0) / 10000.0;
        final double lon = Math.round(loc.getLongitude() * 10000.0) / 10000.0;
        final double tzHrs = java.util.TimeZone.getDefault().getOffset(System.currentTimeMillis()) / 3600000.0;
        final String label = String.format(Locale.ROOT, "%.4f, %.4f", lat, lon);
        runOnUiThread(() -> {
            if (this.nativeUiController != null && !isFinishing() && !isDestroyed()) {
                this.nativeUiController.applyGpsLocation(lat, lon, label, tzHrs);
            }
        });
    }

    public final void showNativeAppDrawer() {
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed() || this.rootContainer == null) {
                return;
            }
            if (this.nativeAppDrawer == null) {
                this.nativeAppDrawer = new AppDrawerOverlay(this);
                this.rootContainer.addView(this.nativeAppDrawer, new FrameLayout.LayoutParams(-1, -1));
            }
            this.nativeAppDrawer.show();
        });
    }

    public final void hideNativeAppDrawer() {
        runOnUiThread(() -> {
            if (this.nativeAppDrawer != null) {
                this.nativeAppDrawer.hide();
            }
        });
    }

    public final String getAppVersionName() {
        try {
            PackageInfo info = Build.VERSION.SDK_INT >= 33
                    ? getPackageManager().getPackageInfo(getPackageName(), PackageManager.PackageInfoFlags.of(0))
                    : getPackageManager().getPackageInfo(getPackageName(), 0);
            if (info != null && info.versionName != null && !info.versionName.trim().isEmpty()) {
                return info.versionName.trim();
            }
        } catch (Exception ignored) {
        }
        return "0";
    }

    private void addPinnedShortcutsToEntries(List<JSONObject> entries, UserManager um) {
        if (Build.VERSION.SDK_INT < 25) {
            return;
        }
        try {
            LauncherApps la = (LauncherApps) getSystemService(Context.LAUNCHER_APPS_SERVICE);
            if (la == null || !la.hasShortcutHostPermission()) {
                return;
            }
            List<UserHandle> profiles = um != null ? um.getUserProfiles()
                    : Collections.singletonList(android.os.Process.myUserHandle());
            if (profiles == null || profiles.isEmpty()) {
                return;
            }
            LauncherApps.ShortcutQuery query = new LauncherApps.ShortcutQuery();
            query.setQueryFlags(LauncherApps.ShortcutQuery.FLAG_MATCH_PINNED);
            Set<String> seenIds = new HashSet<>();
            for (UserHandle user : profiles) {
                if (user == null) continue;
                List<ShortcutInfo> shortcuts;
                try {
                    shortcuts = la.getShortcuts(query, user);
                } catch (SecurityException ignored) {
                    continue;
                }
                if (shortcuts == null) continue;
                long serial = um != null ? um.getSerialNumberForUser(user) : 0L;
                for (ShortcutInfo sc : shortcuts) {
                    if (sc == null || !sc.isEnabled()) continue;
                    String pkg = sc.getPackage();
                    String scId = sc.getId();
                    if (pkg == null || pkg.isEmpty() || scId == null || scId.isEmpty()) continue;
                    String itemId = "sc:" + serial + ":" + pkg + ":" + scId;
                    if (!seenIds.add(itemId)) continue;
                    CharSequence rawLabel = sc.getShortLabel();
                    if (rawLabel == null || rawLabel.toString().trim().isEmpty()) {
                        rawLabel = sc.getLongLabel();
                    }
                    String label = rawLabel == null ? "" : rawLabel.toString().trim();
                    JSONObject obj = new JSONObject();
                    obj.put("id", itemId);
                    obj.put("kind", "shortcut");
                    obj.put("label", label.isEmpty() ? pkg : label);
                    obj.put("pkg", pkg);
                    obj.put("shortcutId", scId);
                    obj.put("userSerial", serial);
                    entries.add(obj);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private String queryInstalledAppsJsonUncached() {
        try {
            PackageManager pm = getPackageManager();
            Intent queryIntent = new Intent(Intent.ACTION_MAIN);
            queryIntent.addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> resolved = Build.VERSION.SDK_INT >= 33
                    ? pm.queryIntentActivities(queryIntent, PackageManager.ResolveInfoFlags.of(0))
                    : pm.queryIntentActivities(queryIntent, 0);
            String selfPkg = getPackageName();
            Set<String> seenPkgs = new HashSet<>();
            List<JSONObject> entries = new ArrayList<>();
            if (resolved != null) {
                for (ResolveInfo info : resolved) {
                    if (info == null || info.activityInfo == null) continue;
                    String pkg = info.activityInfo.packageName;
                    if (pkg == null || pkg.isEmpty() || selfPkg.equals(pkg) || !seenPkgs.add(pkg)) continue;
                    CharSequence rawLabel = info.loadLabel(pm);
                    String label = rawLabel == null ? "" : rawLabel.toString().trim();
                    JSONObject obj = new JSONObject();
                    obj.put("id", "app:" + pkg);
                    obj.put("kind", "app");
                    obj.put("label", label.isEmpty() ? pkg : label);
                    obj.put("pkg", pkg);
                    entries.add(obj);
                }
            }
            addPinnedShortcutsToEntries(entries, (UserManager) getSystemService(Context.USER_SERVICE));
            Collections.sort(entries, (a, b) -> {
                int cmp = a.optString("label", "").toLowerCase(Locale.ROOT)
                        .compareTo(b.optString("label", "").toLowerCase(Locale.ROOT));
                return cmp != 0 ? cmp : a.optString("id", "").compareTo(b.optString("id", ""));
            });
            JSONArray arr = new JSONArray();
            for (JSONObject entry : entries) arr.put(entry);
            return arr.toString();
        } catch (Exception ignored) {
            return "[]";
        }
    }

    private void refreshInstalledAppsCacheAsync(boolean force) {
        synchronized (this.installedAppsLock) {
            if (this.isAppsRefreshRunning) {
                if (force) {
                    this.pendingAppsRefresh = true;
                }
                return;
            }
            if (!force && this.cachedInstalledAppsJson != null) {
                return;
            }
            this.isAppsRefreshRunning = true;
            this.pendingAppsRefresh = false;
        }
        runBg(() -> {
            boolean updated = false;
            try {
                while (!isFinishing() && !isDestroyed()) {
                    String json = queryInstalledAppsJsonUncached();
                    boolean runAgain;
                    synchronized (this.installedAppsLock) {
                        this.cachedInstalledAppsJson = json;
                        this.installedAppsVersion += 1;
                        runAgain = this.pendingAppsRefresh;
                        this.pendingAppsRefresh = false;
                    }
                    updated = true;
                    if (!runAgain) {
                        break;
                    }
                }
            } finally {
                synchronized (this.installedAppsLock) {
                    this.isAppsRefreshRunning = false;
                    this.pendingAppsRefresh = false;
                }
            }
            if (updated && isAppInForeground) {
                runOnUiThread(() -> {
                    if (this.nativeAppDrawer != null && !isFinishing() && !isDestroyed()) {
                        this.nativeAppDrawer.refreshIfAppsUpdated();
                    }
                    if (this.webView != null && !isFinishing() && !isDestroyed()) {
                        this.webView.evaluateJavascript("if(window.__onInstalledAppsReady)window.__onInstalledAppsReady();", null);
                    }
                });
            }
        });
    }

    public final String getInstalledAppsJson() {
        String cached = this.cachedInstalledAppsJson;
        if (cached != null) {
            return cached;
        }
        refreshInstalledAppsCacheAsync(false);
        return null;
    }

    public final int getInstalledAppsVersion() {
        return this.installedAppsVersion;
    }

    public final void hideSoftKeyboard() {
        runOnUiThread(() -> {
            View currentFocus = getCurrentFocus();
            if (currentFocus == null) {
                currentFocus = this.webView;
            }
            if (currentFocus != null) {
                InputMethodManager inputMethodManager = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (inputMethodManager != null) {
                    inputMethodManager.hideSoftInputFromWindow(currentFocus.getWindowToken(), 0);
                }
            }
        });
    }

    public final boolean launchShortcut(String pkg, String shortcutId, long userSerial) {
        if (Build.VERSION.SDK_INT < 25 || pkg == null || shortcutId == null) {
            return false;
        }
        String safePkg = pkg.trim();
        String safeId = shortcutId.trim();
        if (safePkg.isEmpty() || safeId.isEmpty()) {
            return false;
        }
        try {
            LauncherApps la = (LauncherApps) getSystemService(Context.LAUNCHER_APPS_SERVICE);
            UserManager um = (UserManager) getSystemService(Context.USER_SERVICE);
            if (la == null || um == null) {
                return false;
            }
            UserHandle user = um.getUserForSerialNumber(userSerial);
            if (user == null) {
                user = android.os.Process.myUserHandle();
            }
            la.startShortcut(safePkg, safeId, null, null, user);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public final void unpinShortcut(String pkg, String shortcutId, long userSerial) {
        if (Build.VERSION.SDK_INT < 25 || pkg == null || shortcutId == null) {
            return;
        }
        final String safePkg = pkg.trim();
        final String safeId = shortcutId.trim();
        if (safePkg.isEmpty() || safeId.isEmpty()) {
            return;
        }
        runBg(() -> {
            try {
                LauncherApps la = (LauncherApps) getSystemService(Context.LAUNCHER_APPS_SERVICE);
                UserManager um = (UserManager) getSystemService(Context.USER_SERVICE);
                if (la == null || um == null || !la.hasShortcutHostPermission()) {
                    return;
                }
                UserHandle user = um.getUserForSerialNumber(userSerial);
                if (user == null) {
                    user = android.os.Process.myUserHandle();
                }
                LauncherApps.ShortcutQuery query = new LauncherApps.ShortcutQuery();
                query.setPackage(safePkg);
                query.setQueryFlags(LauncherApps.ShortcutQuery.FLAG_MATCH_PINNED);
                List<ShortcutInfo> current = la.getShortcuts(query, user);
                List<String> keepIds = new ArrayList<>();
                if (current != null) {
                    for (ShortcutInfo sc : current) {
                        if (sc != null && sc.getId() != null && !safeId.equals(sc.getId())) {
                            keepIds.add(sc.getId());
                        }
                    }
                }
                la.pinShortcuts(safePkg, keepIds, user);
                invalidateInstalledAppsAndRefreshAsync();
            } catch (Exception ignored) {
            }
        });
    }

    private void invalidateInstalledAppsAndRefreshAsync() {
        synchronized (this.installedAppsLock) {
            this.cachedInstalledAppsJson = null;
            this.installedAppsVersion += 1;
        }
        if (isLauncherModeEnabled() || isDefaultHomeApp()) {
            refreshInstalledAppsCacheAsync(true);
        }
    }

    private void handlePinShortcutIntent(Intent intent) {
        if (Build.VERSION.SDK_INT < 26 || intent == null) {
            return;
        }
        if (!LauncherApps.ACTION_CONFIRM_PIN_SHORTCUT.equals(intent.getAction())) {
            return;
        }
        try {
            LauncherApps la = (LauncherApps) getSystemService(Context.LAUNCHER_APPS_SERVICE);
            if (la == null) {
                return;
            }
            LauncherApps.PinItemRequest req = la.getPinItemRequest(intent);
            if (req != null && req.getRequestType() == LauncherApps.PinItemRequest.REQUEST_TYPE_SHORTCUT && req.isValid()) {
                if (req.accept()) {
                    invalidateInstalledAppsAndRefreshAsync();
                    showUiToast(
                            pickText(this, "Pintasan ditambahkan ke daftar aplikasi.", "Shortcut added to your app list."),
                            false
                    );
                }
            }
        } catch (Exception ignored) {
        }
    }

    public final boolean launchApp(String pkg) {
        if (pkg == null) {
            return false;
        }
        String safePkg = pkg.trim();
        if (safePkg.isEmpty() || getPackageName().equals(safePkg)) {
            return false;
        }
        try {
            Intent launchIntent = getPackageManager().getLaunchIntentForPackage(safePkg);
            if (launchIntent == null) {
                return false;
            }
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(launchIntent);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public final String getFavoriteAppsJson() {
        try {
            Set<String> saved = getSurfacePrefs().getStringSet(PREF_LAUNCHER_FAVORITE_PKGS, Collections.emptySet());
            JSONArray arr = new JSONArray();
            if (saved != null) {
                for (String pkg : saved) {
                    if (pkg != null && !pkg.trim().isEmpty()) {
                        arr.put(pkg.trim());
                    }
                }
            }
            return arr.toString();
        } catch (Exception ignored) {
            return "[]";
        }
    }

    public final String toggleFavoriteApp(String pkg) {
        String safePkg = pkg == null ? "" : pkg.trim();
        if (safePkg.isEmpty() || getPackageName().equals(safePkg)) {
            return getFavoriteAppsJson();
        }
        try {
            SharedPreferences prefs = getSurfacePrefs();
            Set<String> prev = prefs.getStringSet(PREF_LAUNCHER_FAVORITE_PKGS, Collections.emptySet());
            // Always copy before mutating SharedPreferences StringSet (Android API contract).
            Set<String> next = prev == null ? new HashSet<>() : new HashSet<>(prev);
            if (!next.add(safePkg)) {
                next.remove(safePkg);
            }
            prefs.edit().putStringSet(PREF_LAUNCHER_FAVORITE_PKGS, next).apply();
        } catch (Exception ignored) {
        }
        return getFavoriteAppsJson();
    }

    public final String setFavoriteAppsJson(String jsonArray) {
        try {
            Set<String> next = new HashSet<>();
            if (jsonArray != null && !jsonArray.trim().isEmpty()) {
                JSONArray arr = new JSONArray(jsonArray);
                String selfPkg = getPackageName();
                for (int i = 0; i < arr.length(); i++) {
                    String raw = arr.optString(i, "").trim();
                    if (!raw.isEmpty() && !selfPkg.equals(raw)) {
                        next.add(raw);
                    }
                }
            }
            getSurfacePrefs().edit().putStringSet(PREF_LAUNCHER_FAVORITE_PKGS, next).apply();
        } catch (Exception ignored) {
        }
        return getFavoriteAppsJson();
    }

    public final boolean openAppInfo(String pkg) {
        String safePkg = pkg == null ? "" : pkg.trim();
        if (safePkg.isEmpty()) {
            return false;
        }
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", safePkg, null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public final boolean uninstallApp(String pkg) {
        String safePkg = pkg == null ? "" : pkg.trim();
        if (safePkg.isEmpty() || getPackageName().equals(safePkg)) {
            return false;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_DELETE,
                    Uri.fromParts("package", safePkg, null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public static String truncateText(String str, String str2, int i) {
        String strReplaceAll = str == null ? "" : str.trim().replaceAll("\\s+", " ");
        if (!strReplaceAll.isEmpty()) {
            str2 = strReplaceAll;
        }
        if (str2.length() <= i) {
            return str2;
        }
        return str2.substring(0, i - 1).trim() + "…";
    }

    public static boolean isAppAssetUri(Uri uri) {
        if (uri != null && "https".equalsIgnoreCase(uri.getScheme()) && "appassets.androidplatform.net".equalsIgnoreCase(uri.getHost())) {
            return (uri.getPort() == -1 || uri.getPort() == 443) && uri.getUserInfo() == null;
        }
        return false;
    }

    public static boolean isEnglish(Context context) {
        if (context == null) {
            return false;
        }
        String lang = context.getApplicationContext()
                .getSharedPreferences("routine_surfaces", Context.MODE_PRIVATE)
                .getString(PREF_APP_LANGUAGE, "id");
        return "en".equals(lang);
    }

    public static String pickText(Context context, String idText, String enText) {
        return isEnglish(context) ? enText : idText;
    }

    public final void ensureOngoingNotificationChannel() {
        if (Build.VERSION.SDK_INT < 26) {
            return;
        }
        NotificationManager nm = getCachedNotificationManager();
        if (nm == null) {
            return;
        }
        NotificationChannel notificationChannel = new NotificationChannel(
                "active_routine_v2",
                pickText(this, getString(R.string.lockscreen_channel_name), "Routine on lock screen"),
                NotificationManager.IMPORTANCE_DEFAULT
        );
        notificationChannel.setDescription(pickText(
                this,
                getString(R.string.lockscreen_channel_description),
                "Shows a concise summary of your active routine and memorization target."
        ));
        notificationChannel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
        notificationChannel.setSound(null, null);
        notificationChannel.enableVibration(false);
        notificationChannel.enableLights(false);
        nm.createNotificationChannel(notificationChannel);
    }

    public final void notifyExportResult(String status) {
        final String safe = ("saved".equals(status) || "cancelled".equals(status)) ? status : "failed";
        runOnUiThread(() -> {
            if (this.webView != null && !isFinishing() && !isDestroyed()) {
                this.webView.evaluateJavascript("if(window.__onAndroidExportResult)window.__onAndroidExportResult('" + safe + "');", null);
            }
        });
    }

    public final void stagePendingBackupAsync(String fileName, String jsonPayload) {
        this.pendingBackupFileName = fileName;
        this.pendingBackupJson = jsonPayload;
        runBg(() -> {
            try {
                stagePendingBackup(fileName, jsonPayload);
            } catch (Exception ignored) {
            }
        });
    }

    public final void stagePendingBackup(String fileName, String jsonPayload) throws IOException {
        if (this.pendingBackupJson != jsonPayload) {
            return;
        }
        this.pendingBackupFileName = fileName;
        this.pendingBackupJson = jsonPayload;
        File cacheFile = new File(getCacheDir(), PENDING_BACKUP_CACHE_FILE);
        File tmpFile = new File(getCacheDir(), PENDING_BACKUP_CACHE_FILE + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmpFile)) {
            fos.write(jsonPayload.getBytes(StandardCharsets.UTF_8));
            fos.flush();
        }
        if (cacheFile.exists() && !cacheFile.delete()) {
            // Best-effort replace below.
        }
        if (!tmpFile.renameTo(cacheFile)) {
            try (FileOutputStream fos = new FileOutputStream(cacheFile)) {
                fos.write(jsonPayload.getBytes(StandardCharsets.UTF_8));
                fos.flush();
            }
            tmpFile.delete();
        }
        getSurfacePrefs().edit().putString(PREF_PENDING_BACKUP_NAME, fileName).apply();
    }

    private byte[] loadPendingBackupBytes() {
        if (this.pendingBackupJson != null) {
            return this.pendingBackupJson.getBytes(StandardCharsets.UTF_8);
        }
        // [SAF-PROCESS-DEATH] Recover staged JSON if Android recreated MainActivity while CREATE_DOCUMENT was open.
        File cacheFile = new File(getCacheDir(), PENDING_BACKUP_CACHE_FILE);
        if (!cacheFile.exists()) {
            return null;
        }
        try (FileInputStream fis = new FileInputStream(cacheFile);
             ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = fis.read(buf)) >= 0) {
                bos.write(buf, 0, n);
            }
            return bos.toByteArray();
        } catch (IOException ignored) {
            return null;
        }
    }

    public final void clearPendingBackup() {
        this.pendingBackupFileName = null;
        this.pendingBackupJson = null;
        getSurfacePrefs().edit().remove(PREF_PENDING_BACKUP_NAME).apply();
        File cacheFile = new File(getCacheDir(), PENDING_BACKUP_CACHE_FILE);
        if (cacheFile.exists()) {
            cacheFile.delete();
        }
        File tmpFile = new File(getCacheDir(), PENDING_BACKUP_CACHE_FILE + ".tmp");
        if (tmpFile.exists()) {
            tmpFile.delete();
        }
    }

    public final void applyLockScreenSetting(boolean enabled, boolean promptOverlayIfMissing) {
        if (!enabled && Boolean.FALSE.equals(this.lastAppliedLockScreenEnabled)) {
            return;
        }
        this.lastAppliedLockScreenEnabled = enabled;
        int legacyLockFlags = WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON;
        if (Build.VERSION.SDK_INT >= 27) {
            setShowWhenLocked(enabled);
            setTurnScreenOn(enabled);
        } else if (enabled) {
            getWindow().addFlags(legacyLockFlags);
        } else {
            getWindow().clearFlags(legacyLockFlags);
        }
        Intent intent = new Intent(this, (Class<?>) ScreenWakeService.class);
        if (enabled) {
            if (promptOverlayIfMissing && !Settings.canDrawOverlays(this)) {
                startActivity(new Intent("android.settings.action.MANAGE_OVERLAY_PERMISSION", Uri.parse("package:" + getPackageName())));
            }
            if (Build.VERSION.SDK_INT >= 26) {
                startForegroundService(intent);
            } else {
                startService(intent);
            }
        } else {
            stopService(intent);
        }
    }

    private void initLockScreenWake() {
        // [LOCKSCREEN-DEFAULT-OFF] Default false on fresh install so users are not spammed by overlay prompts/wake service
        boolean lockEnabled = getSurfacePrefs().getBoolean("lockscreen_enabled", false);
        applyLockScreenSetting(lockEnabled, lockEnabled);
    }

    public final void setupWebView() {
        WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & 2) != 0);
        RutinitasAssetLoader assetLoader = new RutinitasAssetLoader(this);
        this.webView.getSettings().setJavaScriptEnabled(true);
        this.webView.getSettings().setDomStorageEnabled(true);
        this.webView.getSettings().setDatabaseEnabled(true);
        this.webView.getSettings().setGeolocationEnabled(true);
        this.webView.getSettings().setAllowFileAccess(false);
        this.webView.getSettings().setAllowContentAccess(true);
        this.webView.getSettings().setSupportZoom(false);
        this.webView.getSettings().setBuiltInZoomControls(false);
        this.webView.getSettings().setDisplayZoomControls(false);
        this.webView.getSettings().setTextZoom(100);
        this.webView.getSettings().setMixedContentMode(1);
        if (Build.VERSION.SDK_INT >= 26) {
            this.webView.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        }
        GeolocationPermissions geolocationPermissions = GeolocationPermissions.getInstance();
        geolocationPermissions.clear("https://appassets.androidplatform.net");
        geolocationPermissions.clear("https://appassets.androidplatform.net/");
        this.webView.addJavascriptInterface(new RutinitasJsBridge(this), "RutinitasAndroid");
        this.webView.setWebViewClient(new RutinitasWebViewClient(this, assetLoader));
        this.webView.setWebChromeClient(new RutinitasWebChromeClient(this));
    }

    public final SharedPreferences getSurfacePrefs() {
        return getSharedPreferences("routine_surfaces", 0);
    }

    public final void handleBackNavigation() {
        if (this.nativeAppDrawer != null && this.nativeAppDrawer.isShowing()) {
            this.nativeAppDrawer.hide();
            return;
        }
        if (USE_NATIVE_UI && this.nativeUiController != null) {
            if (this.nativeUiController.getActiveTab() == com.rutinitas.hafiz.ui.compose.NavTab.QURAN) {
                this.nativeUiController.handleQuranBack();
                return;
            }
            if (this.nativeUiController.handleBack()) {
                return;
            }
            if (!isDefaultHomeApp()) {
                finish();
            }
            return;
        }
        WindowInsets rootWindowInsets;
        if (this.webView == null) {
            if (!isDefaultHomeApp()) {
                super.onBackPressed();
            }
            return;
        }
        if (Build.VERSION.SDK_INT < 30 || (rootWindowInsets = getWindow().getDecorView().getRootWindowInsets()) == null || !rootWindowInsets.isVisible(WindowInsets.Type.ime())) {
            // [SINGLE-BACK-HANDLER] Delegate overlay closing order to main.js window.__onAndroidBack.
            this.webView.evaluateJavascript("window.__onAndroidBack ? window.__onAndroidBack() : 'exit'", new ValueCallback<String>() {
                @Override
                public final void onReceiveValue(String obj) {
                    if ("\"exit\"".equals(obj) && !MainActivity.this.isDefaultHomeApp()) {
                        MainActivity.this.finish();
                    }
                }
            });
            return;
        }
        View currentFocus = getCurrentFocus();
        if (currentFocus == null) {
            currentFocus = this.webView;
        }
        InputMethodManager inputMethodManager = (InputMethodManager) getSystemService("input_method");
        if (inputMethodManager != null) {
            inputMethodManager.hideSoftInputFromWindow(currentFocus.getWindowToken(), 0);
        }
    }

    public final void updateOngoingNotification() {
        Notification.Builder builder;
        Notification.Builder builder2;
        int i;
        String str = this.lockScreenTitle + "|" + this.lockScreenText + "|" + this.hasCountdown + "|" + (this.hasCountdown ? this.remainingSeconds / 60 : 0);
        if (str.equals(this.lastNotificationSignature)) {
            return;
        }
        this.lastNotificationSignature = str;

        PendingIntent activity = PendingIntent.getActivity(this, 2401, new Intent(this, (Class<?>) MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        long jCurrentTimeMillis = System.currentTimeMillis();
        if (Build.VERSION.SDK_INT >= 26) {
            builder = new Notification.Builder(this, "active_routine_v2");
            builder2 = new Notification.Builder(this, "active_routine_v2");
        } else {
            builder = new Notification.Builder(this);
            builder.setPriority(0).setSound(null).setVibrate(new long[0]);
            builder2 = new Notification.Builder(this);
        }
        String fallbackBody = pickText(this, "Lihat target rutinitas hari ini.", "View today's routine target.");
        builder.setSmallIcon(R.drawable.ic_notification).setContentTitle(truncateText(this.lockScreenTitle, "Rutinitas Hafiz", 30)).setContentText(truncateText(this.lockScreenText, fallbackBody, 72)).setVisibility(0).setPublicVersion(builder2.setSmallIcon(R.drawable.ic_notification).setContentTitle(truncateText(this.lockScreenTitle, "Rutinitas Hafiz", 30)).setContentText(truncateText(this.lockScreenText, fallbackBody, 72)).setVisibility(1).setCategory("status").build()).setCategory("status").setOngoing(true).setOnlyAlertOnce(true).setShowWhen(this.hasCountdown).setContentIntent(activity);
        if (this.hasCountdown && (i = this.remainingSeconds) > 0) {
            builder.setWhen((((long) i) * 1000) + jCurrentTimeMillis);
            builder.setUsesChronometer(true);
            builder.setChronometerCountDown(true);
        }
        NotificationManager nm = getCachedNotificationManager();
        if (nm != null) {
            nm.notify(2401, builder.build());
        }
    }

    /* JADX WARN: Type inference failed for: r0v5, types: [s] */
    public final void registerBackCallback() {
        if (Build.VERSION.SDK_INT < 33 || this.isBackCallbackRegistered) {
            return;
        }
        if (this.backCallback == null) {
            this.backCallback = new OnBackInvokedCallback() { // from class: s
                @Override // android.window.OnBackInvokedCallback
                public final void onBackInvoked() {
                    MainActivity mainActivity = MainActivity.this;
                    int i = MainActivity.r;
                    mainActivity.handleBackNavigation();
                }
            };
        }
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(0, this.backCallback);
        this.isBackCallbackRegistered = true;
    }

    public final void startNativeBackupExport(String fileName, String jsonPayload) {
        if (jsonPayload == null || jsonPayload.isEmpty()) {
            return;
        }
        stagePendingBackupAsync(fileName, jsonPayload);
        try {
            Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("application/json");
            intent.putExtra(Intent.EXTRA_TITLE, fileName);
            startActivityForResult(intent, 4104);
        } catch (Exception e) {
            showUiToast(
                    pickText(this, "Gagal membuka pemilih file.", "Could not open file picker."),
                    false
            );
        }
    }

    public final void startNativeBackupImport() {
        try {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            intent.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/plain"});
            startActivityForResult(intent, 4106);
        } catch (Exception e) {
            showUiToast(
                    pickText(this, "Gagal membuka pemilih file.", "Could not open file picker."),
                    false
            );
        }
    }

    public final void requestNotificationPermissionIfNeeded() {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 4102);
        }
    }

    public final void openOverlaySettingsFromNativeUi() {
        try {
            startActivity(new Intent("android.settings.action.MANAGE_OVERLAY_PERMISSION",
                    Uri.parse("package:" + getPackageName())));
        } catch (Exception ignored) {
            try {
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", getPackageName(), null)));
            } catch (Exception ignored2) {
            }
        }
    }

    public final void openNotificationSettingsFromNativeUi() {
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                startActivity(intent);
            } else {
                startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                        Uri.fromParts("package", getPackageName(), null)));
            }
        } catch (Exception ignored) {
        }
    }

    public final void openDateTimeSettingsFromNativeUi() {
        try {
            startActivity(new Intent(Settings.ACTION_DATE_SETTINGS));
        } catch (Exception ignored) {
            try {
                startActivity(new Intent(Settings.ACTION_SETTINGS));
            } catch (Exception ignored2) {
            }
        }
    }

    public final String testTimerAlarmSoundFromNativeUi() {
        refreshAudioFeedbackState();
        TimerAlarmReceiver.playCustomChimeAsync(this, null, true);
        return this.cachedAlarmAudioWarning != null ? this.cachedAlarmAudioWarning : "";
    }

    public final void openExactAlarmSettingsFromNativeUi() {
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM,
                        Uri.parse("package:" + getPackageName())));
                return;
            } catch (Exception ignored) {
            }
        }
        try {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.fromParts("package", getPackageName(), null)));
        } catch (Exception ignored) {
        }
    }

    @Override // android.app.Activity
    public final void onActivityResult(int i, int i2, Intent intent) {
        super.onActivityResult(i, i2, intent);
        if (i == 4103) {
            Uri[] uriArr = (i2 != -1 || intent == null || intent.getData() == null) ? null : new Uri[]{intent.getData()};
            ValueCallback valueCallback = this.filePathCallback;
            if (valueCallback != null) {
                valueCallback.onReceiveValue(uriArr);
            }
            this.filePathCallback = null;
            return;
        }
        if (i == 4104) {
            if (i2 == -1 && intent != null && intent.getData() != null) {
                final Uri targetUri = intent.getData();
                final byte[] backupBytes = loadPendingBackupBytes();
                if (backupBytes == null) {
                    clearPendingBackup();
                    showUiToast(
                            pickText(this, "Data cadangan tidak ditemukan. Silakan ekspor ulang.", "Backup data not found. Please export again."),
                            true
                    );
                    notifyExportResult("failed");
                } else {
                    clearPendingBackup();
                    runBg(() -> {
                        boolean ok = false;
                        try (OutputStream os = getContentResolver().openOutputStream(targetUri)) {
                            if (os == null) {
                                throw new IllegalStateException("Output stream unavailable");
                            }
                            os.write(backupBytes);
                            os.flush();
                            ok = true;
                        } catch (Exception ignored) {
                            ok = false;
                        }
                        final boolean saved = ok;
                        runOnUiThread(() -> {
                            if (isFinishing() || isDestroyed()) {
                                return;
                            }
                            showUiToast(
                                    saved
                                            ? pickText(MainActivity.this, "Cadangan jadwal berhasil disimpan.", "Schedule backup saved.")
                                            : pickText(MainActivity.this, "Gagal menyimpan cadangan jadwal.", "Failed to save schedule backup."),
                                    !saved
                            );
                            notifyExportResult(saved ? "saved" : "failed");
                        });
                    });
                }
            } else {
                clearPendingBackup();
                notifyExportResult("cancelled");
            }
            return;
        }
        
        if (i == 4106 && i2 == -1 && intent != null && intent.getData() != null) {
            final Uri srcUri = intent.getData();
            runBg(() -> {
                String rawJson = null;
                try (java.io.InputStream is = getContentResolver().openInputStream(srcUri);
                     ByteArrayOutputStream bos = new ByteArrayOutputStream()) {
                    if (is != null) {
                        byte[] buf = new byte[8192];
                        int n;
                        int total = 0;
                        while ((n = is.read(buf)) >= 0) {
                            total += n;
                            if (total > 5 * 1024 * 1024) {
                                throw new IOException("Backup exceeds 5MB");
                            }
                            bos.write(buf, 0, n);
                        }
                        rawJson = bos.toString("UTF-8");
                    }
                } catch (Exception ignored) {
                    rawJson = null;
                }
                final String finalRaw = rawJson;
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) {
                        return;
                    }
                    if (finalRaw == null || finalRaw.trim().isEmpty()) {
                        showUiToast(
                                pickText(MainActivity.this, "File cadangan kosong atau tidak terbaca.", "Backup file is empty or unreadable."),
                                true
                        );
                        return;
                    }
                    if (MainActivity.this.nativeUiController != null) {
                        MainActivity.this.nativeUiController.importBackupRaw(finalRaw, (ok, msg) -> {
                            showUiToast(msg, !ok);
                            return kotlin.Unit.INSTANCE;
                        });
                    }
                });
            });
        }
    }

    @Override // android.app.Activity
    public final void onBackPressed() {
        handleBackNavigation();
    }

    public final boolean resolveInitialDarkTheme() {
        String pref = getSurfacePrefs().getString("theme_preference", "system");
        if ("dark".equals(pref)) {
            return true;
        }
        if ("light".equals(pref)) {
            return false;
        }
        return (getResources().getConfiguration().uiMode & 48) == 32;
    }

    public final void applyNativeTheme(boolean isDark) {
        // [PERF-NATIVE-THEME-GUARD] Skip redundant window/View/SystemUiVisibility updates when theme has not changed.
        if (this.hasAppliedNativeTheme && this.isDarkTheme == isDark) {
            return;
        }
        this.hasAppliedNativeTheme = true;
        this.isDarkTheme = isDark;
        int color = isDark ? COLOR_BG_DARK : COLOR_BG_LIGHT;
        androidx.activity.SystemBarStyle barStyle = isDark
                ? androidx.activity.SystemBarStyle.dark(android.graphics.Color.TRANSPARENT)
                : androidx.activity.SystemBarStyle.light(
                        android.graphics.Color.TRANSPARENT,
                        android.graphics.Color.TRANSPARENT
                );
        androidx.activity.EdgeToEdge.enable(this, barStyle, barStyle);
        getWindow().setBackgroundDrawable(new ColorDrawable(color));
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        getWindow().clearFlags(
                WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS
                | WindowManager.LayoutParams.FLAG_TRANSLUCENT_NAVIGATION
        );
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(color);
            getWindow().setNavigationBarColor(color);
        }
        if (Build.VERSION.SDK_INT >= 29) {
            getWindow().setStatusBarContrastEnforced(false);
            getWindow().setNavigationBarContrastEnforced(false);
        }
        if (this.rootContainer != null) {
            this.rootContainer.setBackgroundColor(color);
        }
        if (this.webView != null) {
            this.webView.setBackgroundColor(color);
        }
        if (this.nativeAppDrawer != null) {
            this.nativeAppDrawer.applyTheme(isDark);
        }
        View decorView = getWindow().getDecorView();
        androidx.core.view.WindowInsetsControllerCompat insetsCtrl =
                androidx.core.view.WindowCompat.getInsetsController(getWindow(), decorView);
        if (insetsCtrl != null) {
            insetsCtrl.setAppearanceLightStatusBars(!isDark);
            insetsCtrl.setAppearanceLightNavigationBars(!isDark);
        }
    }

    private static void writeLeInt(byte[] buf, int offset, int value) {
        buf[offset] = (byte) (value & 0xFF);
        buf[offset + 1] = (byte) ((value >> 8) & 0xFF);
        buf[offset + 2] = (byte) ((value >> 16) & 0xFF);
        buf[offset + 3] = (byte) ((value >> 24) & 0xFF);
    }

    private static void writeLeShort(byte[] buf, int offset, int value) {
        buf[offset] = (byte) (value & 0xFF);
        buf[offset + 1] = (byte) ((value >> 8) & 0xFF);
    }

    static int resolvePreferredTapSampleRate(Context ctx) {
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am != null) {
                String raw = am.getProperty(AudioManager.PROPERTY_OUTPUT_SAMPLE_RATE);
                if (raw != null && !raw.trim().isEmpty()) {
                    int parsed = Integer.parseInt(raw.trim());
                    if (parsed == 44100 || parsed == 48000 || parsed == 96000 || parsed == 32000 || parsed == 24000 || parsed == 22050) {
                        return parsed > 48000 ? 48000 : parsed;
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return 48000;
    }

    private int resolvePreferredTapSampleRate() {
        return resolvePreferredTapSampleRate(this);
    }

    static AudioAttributes buildTapAudioAttributes() {
        return new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_GAME)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();
    }

    static short[] synthesizeTapClickPcm(int sampleRate, double pitchScale) {
        final int leadSamples = Math.max(0, (sampleRate * TAP_LEAD_IN_MS) / 1000);
        final int coreSamples = Math.max(1, (sampleRate * TAP_CORE_DURATION_MS) / 1000);
        final int tailSamples = Math.max(0, (sampleRate * TAP_TAIL_PAD_MS) / 1000);
        final int totalSamples = leadSamples + coreSamples + tailSamples;
        short[] pcm = new short[totalSamples];

        double phase = 0.0;
        for (int i = 0; i < coreSamples; i++) {
            double t = (double) i / (double) sampleRate;
            double attack = Math.min(1.0, t / 0.0020);
            double release = t > 0.024 ? Math.max(0.0, (0.030 - t) / 0.006) : 1.0;
            double env = attack * release * Math.exp(-t * 170.0);
            double freq = (240.0 + 680.0 * Math.exp(-t * 280.0)) * pitchScale;
            phase += (2.0 * Math.PI * freq) / (double) sampleRate;
            double wave = (Math.sin(phase) * 0.72 + Math.sin(phase * 0.5) * 0.28) * env * 0.82;
            pcm[leadSamples + i] = (short) Math.round(Math.max(-1.0, Math.min(1.0, wave)) * 32767.0);
        }
        return pcm;
    }

    private static short[] synthesizeSilentPrimerPcm(int sampleRate) {
        final int primerSamples = Math.max(64, (sampleRate * TAP_PRIMER_DURATION_MS) / 1000);
        return new short[primerSamples];
    }

    private void ensureTapPcmBuffersLocked(int sampleRate) {
        if (this.cachedTapPcmPrimary != null
                && this.cachedTapPcmSecondary != null
                && this.cachedTapPcmSampleRate == sampleRate) {
            return;
        }
        this.cachedTapPcmPrimary = synthesizeTapClickPcm(sampleRate, 0.98);
        this.cachedTapPcmSecondary = synthesizeTapClickPcm(sampleRate, 1.05);
        this.cachedTapPcmSampleRate = sampleRate;
    }

    static File writeWavFileAtomic(Context ctx, String fileName, short[] pcm, int sampleRate) throws Exception {
        File cacheDir = ctx.getCacheDir();
        String[] legacyFiles = {
                "rutinitas_tap_click_v1.wav",
                "rutinitas_tap_click_v2.wav",
                "rutinitas_tap_primary_v3.wav",
                "rutinitas_tap_secondary_v3.wav"
        };
        for (String legacy : legacyFiles) {
            File lf = new File(cacheDir, legacy);
            if (lf.exists()) {
                lf.delete();
            }
        }
        File outFile = new File(cacheDir, fileName);
        final int dataSize = pcm.length * 2;
        final int totalSize = 44 + dataSize;
        if (outFile.exists() && outFile.length() == totalSize) {
            return outFile;
        }
        byte[] buf = new byte[totalSize];
        buf[0] = 'R'; buf[1] = 'I'; buf[2] = 'F'; buf[3] = 'F';
        writeLeInt(buf, 4, 36 + dataSize);
        buf[8] = 'W'; buf[9] = 'A'; buf[10] = 'V'; buf[11] = 'E';
        buf[12] = 'f'; buf[13] = 'm'; buf[14] = 't'; buf[15] = ' ';
        writeLeInt(buf, 16, 16);
        writeLeShort(buf, 20, 1);
        writeLeShort(buf, 22, 1);
        writeLeInt(buf, 24, sampleRate);
        writeLeInt(buf, 28, sampleRate * 2);
        writeLeShort(buf, 32, 2);
        writeLeShort(buf, 34, 16);
        buf[36] = 'd'; buf[37] = 'a'; buf[38] = 't'; buf[39] = 'a';
        writeLeInt(buf, 40, dataSize);
        for (int i = 0; i < pcm.length; i++) {
            writeLeShort(buf, 44 + (i * 2), pcm[i]);
        }
        File tmpFile = new File(cacheDir, fileName + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmpFile)) {
            fos.write(buf);
            fos.flush();
        }
        if (outFile.exists() && !outFile.delete()) {
            // Best-effort replace below.
        }
        if (!tmpFile.renameTo(outFile)) {
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(buf);
                fos.flush();
            }
            tmpFile.delete();
        }
        return outFile;
    }

    private Handler ensureTapAudioHandler() {
        Handler existing = this.tapAudioHandler;
        if (existing != null) {
            return existing;
        }
        synchronized (this.tapSoundLock) {
            if (isFinishing() || isDestroyed()) {
                return null;
            }
            if (this.tapAudioHandler == null) {
                HandlerThread thread = new HandlerThread("rutinitas-tap-audio");
                thread.start();
                this.tapAudioThread = thread;
                this.tapAudioHandler = new Handler(thread.getLooper());
            }
            return this.tapAudioHandler;
        }
    }

    public final void refreshAudioFeedbackState() {
        try {
            AudioManager am = getCachedAudioManager();
            NotificationManager nm = getCachedNotificationManager();
            boolean alarmMuted = false;
            boolean mediaMuted = false;
            int ringerMode = AudioManager.RINGER_MODE_NORMAL;
            if (am != null) {
                int alarmVol = am.getStreamVolume(AudioManager.STREAM_ALARM);
                int musicVol = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                boolean alarmMinHit = Build.VERSION.SDK_INT >= 28
                        && am.getStreamMinVolume(AudioManager.STREAM_ALARM) > 0
                        && alarmVol <= am.getStreamMinVolume(AudioManager.STREAM_ALARM)
                        && musicVol == 0;
                alarmMuted = alarmVol == 0 || am.isStreamMute(AudioManager.STREAM_ALARM) || alarmMinHit;
                mediaMuted = musicVol == 0 || am.isStreamMute(AudioManager.STREAM_MUSIC);
                ringerMode = am.getRingerMode();
            }
            this.cachedRingerNormal = ringerMode == AudioManager.RINGER_MODE_NORMAL;
            boolean dndSilent = false;
            boolean dndActive = false;
            if (nm != null && Build.VERSION.SDK_INT >= 23) {
                int filter = nm.getCurrentInterruptionFilter();
                dndSilent = filter == NotificationManager.INTERRUPTION_FILTER_NONE
                        || filter == NotificationManager.INTERRUPTION_FILTER_ALARMS;
                dndActive = filter != NotificationManager.INTERRUPTION_FILTER_ALL
                        && filter != NotificationManager.INTERRUPTION_FILTER_UNKNOWN;
            }
            this.cachedDndSilent = dndSilent;
            boolean silentMode = ringerMode == AudioManager.RINGER_MODE_SILENT
                    || ringerMode == AudioManager.RINGER_MODE_VIBRATE;

            String warning = "";
            if (alarmMuted && mediaMuted) {
                warning = pickText(
                        this,
                        "Volume Media & Alarm 0/bisu. Naikkan volume agar alarm terdengar.",
                        "Media & Alarm volume is 0/muted. Raise volume so the alarm is audible."
                );
            } else if (alarmMuted) {
                warning = pickText(
                        this,
                        "Volume Alarm Android 0/bisu. Naikkan volume alarm untuk layar mati.",
                        "Android Alarm volume is 0/muted. Raise alarm volume for screen-off alerts."
                );
            } else if (mediaMuted) {
                warning = pickText(
                        this,
                        "Volume Media Android 0/bisu. Naikkan volume media untuk bunyi di aplikasi.",
                        "Android Media volume is 0/muted. Raise media volume for in-app sound."
                );
            } else if (dndActive) {
                warning = pickText(
                        this,
                        "Mode Jangan Ganggu (DND) aktif. Alarm bisa dibisukan oleh sistem.",
                        "Do Not Disturb (DND) is active. The alarm may be muted by Android."
                );
            } else if (silentMode) {
                warning = pickText(
                        this,
                        "Mode Senyap/Getar aktif. Pastikan alarm tidak dibisukan.",
                        "Silent/Vibrate mode is active. Ensure alarms are not muted."
                );
            }
            this.cachedAlarmAudioWarning = warning;
            this.audioStateMayBeStale = false;
        } catch (Exception ignored) {
        }
    }

    private void refreshAudioFeedbackStateIfStale() {
        if (!this.audioStateMayBeStale) {
            return;
        }
        refreshAudioFeedbackState();
    }

    public final void refreshSurfacePermissionState() {
        try {
            NotificationManager nm = getCachedNotificationManager();
            boolean canPost;
            if (Build.VERSION.SDK_INT >= 33
                    && checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                canPost = false;
            } else {
                canPost = nm != null && nm.areNotificationsEnabled();
            }
            boolean channelBlocked = false;
            if (Build.VERSION.SDK_INT >= 26) {
                if (nm == null) {
                    channelBlocked = true;
                } else {
                    NotificationChannel ch = nm.getNotificationChannel(TimerAlarmReceiver.CHANNEL_ID);
                    channelBlocked = ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_NONE;
                }
            }
            this.cachedCanPostNotifications = canPost;
            this.cachedTimerAlarmChannelBlocked = channelBlocked;
            this.cachedCanScheduleExactAlarms = TimerAlarmReceiver.canScheduleExactAlarms(this);
        } catch (Exception ignored) {
        }
    }

    public final String getCachedAlarmAudioWarning() {
        return this.cachedAlarmAudioWarning;
    }

    public final boolean canPostNotificationsCached() {
        return this.cachedCanPostNotifications;
    }

    public final boolean isTimerAlarmChannelBlockedCached() {
        return this.cachedTimerAlarmChannelBlocked;
    }

    public final boolean canScheduleExactAlarmsCached() {
        return this.cachedCanScheduleExactAlarms;
    }

    public final String getSurfaceStateSnapshotJson() {
        try {
            SharedPreferences prefs = getSurfacePrefs();
            JSONObject obj = new JSONObject();
            obj.put("lockScreen", prefs.getBoolean("lockscreen_enabled", false));
            obj.put("notification", prefs.getBoolean("notification_enabled", true));
            obj.put("canPost", this.cachedCanPostNotifications);
            obj.put("channelBlocked", this.cachedTimerAlarmChannelBlocked);
            obj.put("canExact", this.cachedCanScheduleExactAlarms);
            obj.put("launcherEnabled", isLauncherModeEnabled());
            obj.put("isDefaultHome", isDefaultHomeApp());
            obj.put("audioWarning", this.cachedAlarmAudioWarning != null ? this.cachedAlarmAudioWarning : "");
            obj.put("appsVersion", this.installedAppsVersion);
            return obj.toString();
        } catch (Exception ignored) {
            return "{}";
        }
    }

    private void releaseSoundPoolAsync(final SoundPool poolToRelease) {
        if (poolToRelease == null) {
            return;
        }
        Handler handler = this.tapAudioHandler;
        if (handler != null) {
            handler.post(() -> {
                try {
                    poolToRelease.release();
                } catch (Exception ignored) {
                }
            });
        } else {
            runBg(() -> {
                try {
                    poolToRelease.release();
                } catch (Exception ignored) {
                }
            });
        }
    }

    private void releaseFallbackTracksAsync(final AudioTrack t1, final AudioTrack t2) {
        if (t1 == null && t2 == null) {
            return;
        }
        Runnable releaseTask = () -> {
            if (t1 != null) {
                try {
                    t1.release();
                } catch (Exception ignored) {
                }
            }
            if (t2 != null) {
                try {
                    t2.release();
                } catch (Exception ignored) {
                }
            }
        };
        Handler handler = this.tapAudioHandler;
        if (handler != null) {
            handler.post(releaseTask);
        } else {
            runBg(releaseTask);
        }
    }

    private AudioTrack createStaticFallbackTrack(short[] pcm, int sampleRate) {
        if (pcm == null || pcm.length == 0) {
            return null;
        }
        AudioTrack track = null;
        try {
            AudioFormat format = new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build();
            AudioTrack.Builder builder = new AudioTrack.Builder()
                    .setAudioAttributes(buildTapAudioAttributes())
                    .setAudioFormat(format)
                    .setBufferSizeInBytes(pcm.length * 2)
                    .setTransferMode(AudioTrack.MODE_STATIC);
            if (Build.VERSION.SDK_INT >= 26) {
                builder.setPerformanceMode(AudioTrack.PERFORMANCE_MODE_LOW_LATENCY);
            }
            track = builder.build();
            if (track.getState() != AudioTrack.STATE_INITIALIZED) {
                track.release();
                return null;
            }
            int written = track.write(pcm, 0, pcm.length);
            if (written != pcm.length) {
                track.release();
                return null;
            }
            return track;
        } catch (Exception ignored) {
            if (track != null) {
                try {
                    track.release();
                } catch (Exception ignored2) {
                }
            }
            return null;
        }
    }

    private boolean playFallbackAudioTrackLocked(boolean isPrimary, float vol, long playNowMs, int requestedSampleRate) {
        int sampleRate = requestedSampleRate > 0 ? requestedSampleRate : (this.activeTapSampleRate > 0 ? this.activeTapSampleRate : 48000);
        ensureTapPcmBuffersLocked(sampleRate);
        if (this.fallbackTrackSampleRate != sampleRate) {
            AudioTrack old1 = this.fallbackTrackPrimary;
            AudioTrack old2 = this.fallbackTrackSecondary;
            this.fallbackTrackPrimary = null;
            this.fallbackTrackSecondary = null;
            this.fallbackTrackSampleRate = sampleRate;
            releaseFallbackTracksAsync(old1, old2);
        }
        AudioTrack track = isPrimary ? this.fallbackTrackPrimary : this.fallbackTrackSecondary;
        if (track == null || track.getState() != AudioTrack.STATE_INITIALIZED) {
            short[] pcm = isPrimary ? this.cachedTapPcmPrimary : this.cachedTapPcmSecondary;
            track = createStaticFallbackTrack(pcm, sampleRate);
            if (isPrimary) {
                this.fallbackTrackPrimary = track;
            } else {
                this.fallbackTrackSecondary = track;
            }
        }
        if (track == null || track.getState() != AudioTrack.STATE_INITIALIZED) {
            return false;
        }
        try {
            if (track.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
                track.stop();
            }
            track.reloadStaticData();
            track.setVolume(vol);
            track.play();
            if (track.getPlayState() == AudioTrack.PLAYSTATE_PLAYING) {
                this.lastTapSoundMs = playNowMs;
                this.pendingTapPlayAtMs = 0L;
                return true;
            }
        } catch (Exception ignored) {
            if (isPrimary) {
                this.fallbackTrackPrimary = null;
            } else {
                this.fallbackTrackSecondary = null;
            }
            releaseFallbackTracksAsync(track, null);
        }
        return false;
    }

    private void initTapSoundPool() {
        final SoundPool createdPool;
        final long nowInitMs = android.os.SystemClock.elapsedRealtime();
        final int targetSampleRate = resolvePreferredTapSampleRate();
        synchronized (this.tapSoundLock) {
            if (isFinishing() || isDestroyed()) {
                return;
            }
            if (this.tapSoundLoading && nowInitMs - this.tapSoundLoadingSinceMs > 3000L) {
                this.tapSoundLoading = false;
            }
            if (this.tapSoundPool != null || this.tapSoundLoading) {
                return;
            }
            this.tapSoundLoading = true;
            this.tapSoundLoadingSinceMs = nowInitMs;
            this.tapSoundLoadedPrimary = false;
            this.tapSoundLoadedSecondary = false;
            this.tapSoundLoadedPrimer = false;
            this.tapSoundIdPrimary = 0;
            this.tapSoundIdSecondary = 0;
            this.tapSoundIdPrimer = 0;
            this.lastTapStreamId = 0;
            this.activeTapSampleRate = targetSampleRate;
            this.audioRouteDirty = false;
            createdPool = new SoundPool.Builder()
                    .setMaxStreams(4)
                    .setAudioAttributes(buildTapAudioAttributes())
                    .build();
            createdPool.setOnLoadCompleteListener((soundPool, sampleId, status) -> {
                Handler cbHandler = this.tapAudioHandler;
                Runnable completeTask = () -> {
                    boolean releaseFailed = false;
                    refreshAudioFeedbackStateIfStale();
                    synchronized (this.tapSoundLock) {
                        if (this.tapSoundPool == soundPool) {
                            boolean isPrimarySample = sampleId == this.tapSoundIdPrimary;
                            boolean isSecondarySample = sampleId == this.tapSoundIdSecondary;
                            boolean isPrimerSample = sampleId != 0 && sampleId == this.tapSoundIdPrimer;
                            if (isPrimerSample) {
                                if (status == 0) {
                                    this.tapSoundLoadedPrimer = true;
                                    long nowMs = android.os.SystemClock.elapsedRealtime();
                                    if (isAppInForeground
                                            && nowMs - this.lastAudioPrimeMs >= TAP_PRIME_DEBOUNCE_MS
                                            && (this.lastTapSoundMs == 0L || nowMs - this.lastTapSoundMs >= 500L)) {
                                        this.lastAudioPrimeMs = nowMs;
                                        soundPool.play(sampleId, 0.0f, 0.0f, 0, 0, 1.0f);
                                    }
                                }
                            } else if (isPrimarySample || isSecondarySample) {
                                if (status == 0) {
                                    if (isPrimarySample) {
                                        this.tapSoundLoadedPrimary = true;
                                    } else {
                                        this.tapSoundLoadedSecondary = true;
                                    }
                                    if (this.tapSoundLoadedPrimary && this.tapSoundLoadedSecondary) {
                                        this.tapSoundLoading = false;
                                    }
                                    this.consecutivePlayFailures = 0;
                                    long nowMs = android.os.SystemClock.elapsedRealtime();
                                    boolean matchesPending = this.pendingTapIsPrimary ? isPrimarySample : isSecondarySample;
                                    if (matchesPending
                                            && this.pendingTapPlayAtMs > 0L
                                            && nowMs - this.pendingTapPlayAtMs <= TAP_PENDING_MAX_AGE_MS
                                            && isAppInForeground) {
                                        int streamId = soundPool.play(sampleId, this.pendingTapVol, this.pendingTapVol, 1, 0, 1.0f);
                                        if (streamId != 0) {
                                            this.lastTapStreamId = streamId;
                                            this.lastTapSoundMs = nowMs;
                                        }
                                        this.pendingTapPlayAtMs = 0L;
                                    } else if (this.pendingTapPlayAtMs > 0L && nowMs - this.pendingTapPlayAtMs > TAP_PENDING_MAX_AGE_MS) {
                                        this.pendingTapPlayAtMs = 0L;
                                    }
                                } else {
                                    this.tapSoundLoadedPrimary = false;
                                    this.tapSoundLoadedSecondary = false;
                                    this.tapSoundLoadedPrimer = false;
                                    this.tapSoundLoading = false;
                                    this.tapSoundPool = null;
                                    this.tapSoundIdPrimary = 0;
                                    this.tapSoundIdSecondary = 0;
                                    this.tapSoundIdPrimer = 0;
                                    this.lastTapStreamId = 0;
                                    releaseFailed = true;
                                }
                            }
                        }
                    }
                    if (releaseFailed) {
                        releaseSoundPoolAsync(soundPool);
                    }
                };
                if (cbHandler != null) {
                    cbHandler.post(completeTask);
                } else {
                    runBg(completeTask);
                }
            });
            this.tapSoundPool = createdPool;
        }
        Handler handler = ensureTapAudioHandler();
        registerAudioDeviceCallbackIfNeeded();
        Runnable loadTask = () -> {
            boolean scheduledLoad = false;
            try {
                short[] primaryPcm;
                short[] secondaryPcm;
                synchronized (this.tapSoundLock) {
                    ensureTapPcmBuffersLocked(targetSampleRate);
                    primaryPcm = this.cachedTapPcmPrimary;
                    secondaryPcm = this.cachedTapPcmSecondary;
                }
                short[] primerPcm = synthesizeSilentPrimerPcm(targetSampleRate);
                File primaryWav = writeWavFileAtomic(this, "rutinitas_tap_primary_v4_" + targetSampleRate + ".wav", primaryPcm, targetSampleRate);
                File secondaryWav = writeWavFileAtomic(this, "rutinitas_tap_secondary_v4_" + targetSampleRate + ".wav", secondaryPcm, targetSampleRate);
                File primerWav = writeWavFileAtomic(this, "rutinitas_tap_primer_v4_" + targetSampleRate + ".wav", primerPcm, targetSampleRate);
                if (primaryWav != null && secondaryWav != null) {
                    synchronized (this.tapSoundLock) {
                        if (this.tapSoundPool == createdPool && !isFinishing() && !isDestroyed()) {
                            this.tapSoundIdPrimary = createdPool.load(primaryWav.getAbsolutePath(), 1);
                            this.tapSoundIdSecondary = createdPool.load(secondaryWav.getAbsolutePath(), 1);
                            if (primerWav != null) {
                                this.tapSoundIdPrimer = createdPool.load(primerWav.getAbsolutePath(), 0);
                            }
                            scheduledLoad = this.tapSoundIdPrimary != 0 && this.tapSoundIdSecondary != 0;
                        }
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (!scheduledLoad) {
                    boolean detached = false;
                    synchronized (this.tapSoundLock) {
                        if (this.tapSoundPool == createdPool) {
                            this.tapSoundPool = null;
                            this.tapSoundIdPrimary = 0;
                            this.tapSoundIdSecondary = 0;
                            this.tapSoundIdPrimer = 0;
                            this.tapSoundLoadedPrimary = false;
                            this.tapSoundLoadedSecondary = false;
                            this.tapSoundLoadedPrimer = false;
                            this.tapSoundLoading = false;
                            this.lastTapStreamId = 0;
                            detached = true;
                        }
                    }
                    if (detached) {
                        try {
                            createdPool.release();
                        } catch (Exception ignored) {
                        }
                    }
                }
            }
        };
        if (handler != null) {
            handler.post(loadTask);
        } else {
            synchronized (this.tapSoundLock) {
                if (this.tapSoundPool == createdPool) {
                    this.tapSoundPool = null;
                    this.tapSoundLoading = false;
                }
            }
            try {
                createdPool.release();
            } catch (Exception ignored) {
            }
        }
    }

    private void registerAudioDeviceCallbackIfNeeded() {
        Handler handler = this.tapAudioHandler;
        AudioManager am = getCachedAudioManager();
        if (handler == null || am == null) {
            return;
        }
        synchronized (this.tapSoundLock) {
            if (this.isAudioDeviceCallbackRegistered || isFinishing() || isDestroyed()) {
                return;
            }
            if (this.audioDeviceCallback == null) {
                this.audioDeviceCallback = new AudioDeviceCallback() {
                    @Override
                    public void onAudioDevicesAdded(AudioDeviceInfo[] addedDevices) {
                        MainActivity.this.audioRouteDirty = true;
                        if (isAppInForeground) {
                            primeTapSoundPoolAsync(false);
                        }
                    }

                    @Override
                    public void onAudioDevicesRemoved(AudioDeviceInfo[] removedDevices) {
                        MainActivity.this.audioRouteDirty = true;
                        if (isAppInForeground) {
                            primeTapSoundPoolAsync(false);
                        }
                    }
                };
            }
            try {
                am.registerAudioDeviceCallback(this.audioDeviceCallback, handler);
                this.isAudioDeviceCallbackRegistered = true;
            } catch (Exception ignored) {
            }
        }
    }

    private void unregisterAudioDeviceCallback() {
        AudioDeviceCallback cb;
        synchronized (this.tapSoundLock) {
            if (!this.isAudioDeviceCallbackRegistered || this.audioDeviceCallback == null) {
                return;
            }
            cb = this.audioDeviceCallback;
            this.isAudioDeviceCallbackRegistered = false;
        }
        try {
            AudioManager am = getCachedAudioManager();
            if (am != null) {
                am.unregisterAudioDeviceCallback(cb);
            }
        } catch (Exception ignored) {
        }
    }

    private void reinitTapSoundPoolAsync() {
        final SoundPool oldPool;
        synchronized (this.tapSoundLock) {
            long nowMs = android.os.SystemClock.elapsedRealtime();
            if (nowMs - this.lastSoundReinitMs < 1500L || isFinishing() || isDestroyed()) {
                return;
            }
            this.lastSoundReinitMs = nowMs;
            this.consecutivePlayFailures = 0;
            oldPool = this.tapSoundPool;
            this.tapSoundPool = null;
            this.tapSoundIdPrimary = 0;
            this.tapSoundIdSecondary = 0;
            this.tapSoundIdPrimer = 0;
            this.tapSoundLoadedPrimary = false;
            this.tapSoundLoadedSecondary = false;
            this.tapSoundLoadedPrimer = false;
            this.tapSoundLoading = false;
            this.tapSoundLoadingSinceMs = 0L;
            this.lastTapStreamId = 0;
        }
        releaseSoundPoolAsync(oldPool);
        initTapSoundPool();
    }

    private void primeTapSoundPoolAsync(final boolean allowReinitIfUnloaded) {
        if (!isAppInForeground || isFinishing() || isDestroyed()) {
            return;
        }
        final Handler handler = ensureTapAudioHandler();
        if (handler == null) {
            return;
        }
        handler.post(() -> {
            if (!isAppInForeground || isFinishing() || isDestroyed()) {
                return;
            }
            refreshAudioFeedbackStateIfStale();
            boolean needLazyInit = false;
            boolean needReinit = false;
            final long nowMs = android.os.SystemClock.elapsedRealtime();
            synchronized (this.tapSoundLock) {
                if (nowMs - this.lastAudioPrimeMs < TAP_PRIME_DEBOUNCE_MS) {
                    return;
                }
                this.lastAudioPrimeMs = nowMs;
                if (this.audioRouteDirty) {
                    int nextRate = resolvePreferredTapSampleRate();
                    if (nextRate != this.activeTapSampleRate) {
                        needReinit = true;
                    } else {
                        this.audioRouteDirty = false;
                    }
                }
                if (!needReinit) {
                    SoundPool pool = this.tapSoundPool;
                    if (pool == null) {
                        if (allowReinitIfUnloaded && !this.tapSoundLoading) {
                            needLazyInit = true;
                        }
                    } else {
                        try {
                            pool.autoResume();
                            if (this.tapSoundLoadedPrimer && this.tapSoundIdPrimer != 0) {
                                pool.play(this.tapSoundIdPrimer, 0.0f, 0.0f, 0, 0, 1.0f);
                            }
                        } catch (Exception ignored) {
                            needReinit = true;
                        }
                    }
                }
            }
            if (needReinit) {
                reinitTapSoundPoolAsync();
            } else if (needLazyInit) {
                initTapSoundPool();
            }
        });
    }

    public final void triggerNativeTapFeedback(String mode, boolean isPrimary) {
        if (mode == null || "off".equals(mode) || !isAppInForeground) {
            return;
        }
        final boolean wantHaptic = "haptic".equals(mode) || "both".equals(mode);
        final boolean wantSound = "sound".equals(mode) || "both".equals(mode);
        final long nowMs = android.os.SystemClock.elapsedRealtime();

        if (wantSound) {
            final Handler handler = ensureTapAudioHandler();
            if (handler != null) {
                handler.post(() -> {
                    if (!isAppInForeground) {
                        return;
                    }
                    refreshAudioFeedbackStateIfStale();
                    final long playNowMs = android.os.SystemClock.elapsedRealtime();
                    final float vol = isPrimary ? 0.72f : 0.58f;
                    boolean needLazyInit = false;
                    boolean needReinit = false;
                    synchronized (this.tapSoundLock) {
                        if (this.tapSoundLoading && playNowMs - this.tapSoundLoadingSinceMs > 3000L) {
                            this.tapSoundLoading = false;
                        }
                        int desiredSampleRate = this.activeTapSampleRate > 0 ? this.activeTapSampleRate : 48000;
                        if (this.audioRouteDirty) {
                            int nextRate = resolvePreferredTapSampleRate();
                            if (nextRate != this.activeTapSampleRate) {
                                desiredSampleRate = nextRate;
                                needReinit = true;
                            } else {
                                this.audioRouteDirty = false;
                            }
                        }
                        if (playNowMs - this.lastTapSoundMs >= 16L) {
                            if (needReinit) {
                                if (!playFallbackAudioTrackLocked(isPrimary, vol, playNowMs, desiredSampleRate)) {
                                    this.pendingTapPlayAtMs = nowMs;
                                    this.pendingTapIsPrimary = isPrimary;
                                    this.pendingTapVol = vol;
                                }
                            } else {
                                int targetId = isPrimary ? this.tapSoundIdPrimary : this.tapSoundIdSecondary;
                                boolean targetLoaded = isPrimary ? this.tapSoundLoadedPrimary : this.tapSoundLoadedSecondary;
                                if (targetLoaded && this.tapSoundPool != null && targetId != 0) {
                                    int streamId = this.tapSoundPool.play(targetId, vol, vol, 1, 0, 1.0f);
                                    if (streamId != 0) {
                                        this.lastTapStreamId = streamId;
                                        this.lastTapSoundMs = playNowMs;
                                        this.consecutivePlayFailures = 0;
                                        this.pendingTapPlayAtMs = 0L;
                                    } else {
                                        this.consecutivePlayFailures += 1;
                                        if (!playFallbackAudioTrackLocked(isPrimary, vol, playNowMs, desiredSampleRate)) {
                                            this.pendingTapPlayAtMs = nowMs;
                                            this.pendingTapIsPrimary = isPrimary;
                                            this.pendingTapVol = vol;
                                        }
                                        if (playNowMs - this.lastSoundReinitMs >= 1500L) {
                                            needReinit = true;
                                        }
                                    }
                                } else {
                                    if (!playFallbackAudioTrackLocked(isPrimary, vol, playNowMs, desiredSampleRate)) {
                                        this.pendingTapPlayAtMs = nowMs;
                                        this.pendingTapIsPrimary = isPrimary;
                                        this.pendingTapVol = vol;
                                    }
                                    if (this.tapSoundPool == null && !this.tapSoundLoading) {
                                        needLazyInit = true;
                                    } else if (!this.tapSoundLoading && !targetLoaded) {
                                        needReinit = true;
                                    }
                                }
                            }
                        }
                    }
                    if (needReinit) {
                        reinitTapSoundPoolAsync();
                    } else if (needLazyInit) {
                        initTapSoundPool();
                    }
                });
            }
        }

        if (wantHaptic && (this.webView != null || this.rootContainer != null)) {
            boolean allowHaptic = false;
            synchronized (this.tapHapticLock) {
                if (nowMs - this.lastTapHapticMs >= 24L) {
                    this.lastTapHapticMs = nowMs;
                    allowHaptic = true;
                }
            }
            if (allowHaptic) {
                final int hapticCode = isPrimary
                        ? HapticFeedbackConstants.KEYBOARD_TAP
                        : (Build.VERSION.SDK_INT >= 21 ? HapticFeedbackConstants.CLOCK_TICK : HapticFeedbackConstants.KEYBOARD_TAP);
                runOnUiThread(() -> {
                    View targetView = this.webView != null ? this.webView : this.rootContainer;
                    if (targetView != null) {
                        targetView.performHapticFeedback(hapticCode, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING);
                    }
                });
            }
        }
    }

    @Override // android.app.Activity, android.content.ComponentCallbacks
    public final void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if ("system".equals(getSurfacePrefs().getString("theme_preference", "system"))) {
            applyNativeTheme((newConfig.uiMode & 48) == 32);
        }
        if (this.webView != null) {
            this.webView.evaluateJavascript("if(window.__onAndroidAppResume)window.__onAndroidAppResume();", null);
        }
    }

    private void syncPackageChangeReceiver(boolean shouldRegister) {
        if (shouldRegister) {
            if (this.isPackageChangeReceiverRegistered || isFinishing() || isDestroyed()) {
                return;
            }
            if (this.packageChangeReceiver == null) {
                this.packageChangeReceiver = new BroadcastReceiver() {
                    @Override // android.content.BroadcastReceiver
                    public void onReceive(Context context, Intent intent) {
                        if (android.os.SystemClock.elapsedRealtime() < MainActivity.this.ignorePkgChangeUntilMs) {
                            return;
                        }
                        if (!Boolean.TRUE.equals(MainActivity.this.cachedLauncherModeEnabled)
                                && !MainActivity.this.getSurfacePrefs().getBoolean(PREF_LAUNCHER_MODE_ENABLED, false)) {
                            return;
                        }
                        MainActivity.this.cachedDefaultHomeApp = null;
                        MainActivity.this.cachedLauncherModeEnabled = null;
                        synchronized (MainActivity.this.installedAppsLock) {
                            MainActivity.this.cachedInstalledAppsJson = null;
                            MainActivity.this.installedAppsVersion += 1;
                        }
                        runBg(() -> {
                            if (!isFinishing() && !isDestroyed()
                                    && (MainActivity.this.isLauncherModeEnabled() || MainActivity.this.isDefaultHomeApp())) {
                                MainActivity.this.refreshInstalledAppsCacheAsync(true);
                            }
                        });
                    }
                };
            }
            IntentFilter pkgFilter = new IntentFilter();
            pkgFilter.addAction(Intent.ACTION_PACKAGE_ADDED);
            pkgFilter.addAction(Intent.ACTION_PACKAGE_REMOVED);
            pkgFilter.addAction(Intent.ACTION_PACKAGE_REPLACED);
            pkgFilter.addAction(Intent.ACTION_PACKAGE_CHANGED);
            pkgFilter.addDataScheme("package");
            try {
                if (Build.VERSION.SDK_INT >= 33) {
                    registerReceiver(this.packageChangeReceiver, pkgFilter, Context.RECEIVER_EXPORTED);
                } else {
                    registerReceiver(this.packageChangeReceiver, pkgFilter);
                }
                this.isPackageChangeReceiverRegistered = true;
            } catch (Exception ignored) {
            }
            syncLauncherAppsCallback(true);
        } else {
            if (this.isPackageChangeReceiverRegistered && this.packageChangeReceiver != null) {
                try {
                    unregisterReceiver(this.packageChangeReceiver);
                } catch (Exception ignored) {
                }
                this.isPackageChangeReceiverRegistered = false;
            }
            syncLauncherAppsCallback(false);
        }
    }

    private void syncLauncherAppsCallback(boolean shouldRegister) {
        try {
            LauncherApps la = (LauncherApps) getSystemService(Context.LAUNCHER_APPS_SERVICE);
            if (la == null) {
                return;
            }
            if (shouldRegister) {
                if (this.isLauncherAppsCallbackRegistered || isFinishing() || isDestroyed()) {
                    return;
                }
                if (this.launcherAppsCallback == null) {
                    this.launcherAppsCallback = new LauncherApps.Callback() {
                        @Override
                        public void onPackageRemoved(String packageName, UserHandle user) {
                            invalidateInstalledAppsAndRefreshAsync();
                        }

                        @Override
                        public void onPackageAdded(String packageName, UserHandle user) {
                            invalidateInstalledAppsAndRefreshAsync();
                        }

                        @Override
                        public void onPackageChanged(String packageName, UserHandle user) {
                            invalidateInstalledAppsAndRefreshAsync();
                        }

                        @Override
                        public void onPackagesAvailable(String[] packageNames, UserHandle user, boolean replacing) {
                            invalidateInstalledAppsAndRefreshAsync();
                        }

                        @Override
                        public void onPackagesUnavailable(String[] packageNames, UserHandle user, boolean replacing) {
                            invalidateInstalledAppsAndRefreshAsync();
                        }

                        @Override
                        public void onShortcutsChanged(String packageName, List<ShortcutInfo> shortcuts, UserHandle user) {
                            invalidateInstalledAppsAndRefreshAsync();
                        }
                    };
                }
                la.registerCallback(this.launcherAppsCallback, new Handler(Looper.getMainLooper()));
                this.isLauncherAppsCallbackRegistered = true;
            } else if (this.isLauncherAppsCallbackRegistered && this.launcherAppsCallback != null) {
                la.unregisterCallback(this.launcherAppsCallback);
                this.isLauncherAppsCallbackRegistered = false;
            }
        } catch (Exception ignored) {
        }
    }

    @Override // android.app.Activity
    public final void onCreate(Bundle bundle) {
        super.onCreate(bundle);
        initLockScreenWake();
        boolean initialDark = resolveInitialDarkTheme();
        int i = Build.VERSION.SDK_INT;
        FrameLayout frameLayout = new FrameLayout(this);
        this.rootContainer = frameLayout;
        if (USE_NATIVE_UI) {
            androidx.core.view.WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
            kotlin.Pair<View, CoreUiController> created = ComposeHost.createRootView(this, getCoreEngineClient());
            this.nativeUiController = created.getSecond();
            frameLayout.addView(created.getFirst(), new FrameLayout.LayoutParams(-1, -1));
            applyNativeTheme(initialDark);
            setContentView(frameLayout);
            runBg(() -> {
                if (!isFinishing() && !isDestroyed()) {
                    refreshAudioFeedbackState();
                    refreshSurfacePermissionState();
                }
            });
            frameLayout.postDelayed(() -> {
                if (!isFinishing() && !isDestroyed()) {
                    initTapSoundPool();
                }
            }, 120L);
        } else {
            WebView webView = new WebView(this);
            this.webView = webView;
            this.webView.setOverScrollMode(2);
            this.webView.setScrollBarStyle(0);
            frameLayout.addView(this.webView, new FrameLayout.LayoutParams(-1, -1));
            applyNativeTheme(initialDark);
            frameLayout.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() { // from class: t
                @Override // android.view.View.OnApplyWindowInsetsListener
                public final WindowInsets onApplyWindowInsets(View view, WindowInsets windowInsets) {
                    int i3 = MainActivity.r;
                    int l = windowInsets.getSystemWindowInsetLeft();
                    int t = windowInsets.getSystemWindowInsetTop();
                    int r = windowInsets.getSystemWindowInsetRight();
                    int b = windowInsets.getSystemWindowInsetBottom();
                    if (MainActivity.this.webView.getPaddingLeft() != l
                            || MainActivity.this.webView.getPaddingTop() != t
                            || MainActivity.this.webView.getPaddingRight() != r
                            || MainActivity.this.webView.getPaddingBottom() != b) {
                        MainActivity.this.webView.setPadding(l, t, r, b);
                    }
                    return windowInsets;
                }
            });
            setContentView(frameLayout);
            setupWebView();
            // [PERF-DEFER-SOUNDPOOL] Warm SoundPool promptly after initial WebView paint without delaying first taps.
            runBg(() -> {
                if (!isFinishing() && !isDestroyed()) {
                    refreshAudioFeedbackState();
                    refreshSurfacePermissionState();
                }
            });
            this.webView.postDelayed(() -> {
                if (!isFinishing() && !isDestroyed()) {
                    initTapSoundPool();
                }
            }, 120L);
        }
        boolean launcherPrefOn = getSurfacePrefs().getBoolean(PREF_LAUNCHER_MODE_ENABLED, false);
        if (launcherPrefOn) {
            refreshLauncherRoleStateAsync();
        } else {
            this.cachedLauncherModeEnabled = Boolean.FALSE;
            this.cachedDefaultHomeApp = Boolean.FALSE;
        }
        if (i >= 26) {
            ensureOngoingNotificationChannel();
            TimerAlarmReceiver.ensureTimerAlarmChannel(this);
        }
        if (this.webView != null) {
            this.webView.loadUrl("https://appassets.androidplatform.net/assets/Rutinitas.html");
        }
        registerBackCallback();
        handlePinShortcutIntent(getIntent());
        if ((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            getCoreEngineClient().runDebugSelfCheckAsync(null);
        } else if (USE_NATIVE_UI) {
            getCoreEngineClient().warmupAsync(null);
        }
        this.timeChangeReceiver = new TimerAlarmReceiver();
        IntentFilter timeFilter = new IntentFilter();
        timeFilter.addAction(Intent.ACTION_TIME_CHANGED);
        timeFilter.addAction(Intent.ACTION_TIMEZONE_CHANGED);
        if (i >= 33) {
            registerReceiver(this.timeChangeReceiver, timeFilter, Context.RECEIVER_EXPORTED);
        } else {
            registerReceiver(this.timeChangeReceiver, timeFilter);
        }
        this.surfaceChangeReceiver = new BroadcastReceiver() {
            @Override // android.content.BroadcastReceiver
            public void onReceive(Context context, Intent intent) {
                runBg(() -> {
                    if (isFinishing() || isDestroyed()) {
                        return;
                    }
                    refreshAudioFeedbackState();
                    if (MainActivity.isAppInForeground) {
                        runOnUiThread(() -> {
                            if (MainActivity.this.webView != null && MainActivity.isAppInForeground
                                    && !isFinishing() && !isDestroyed()) {
                                MainActivity.this.webView.evaluateJavascript("if(window.__onAndroidSurfaceCheck)window.__onAndroidSurfaceCheck();", null);
                            }
                        });
                    }
                });
            }
        };
        IntentFilter surfaceFilter = new IntentFilter();
        surfaceFilter.addAction("android.media.VOLUME_CHANGED_ACTION");
        surfaceFilter.addAction(AudioManager.RINGER_MODE_CHANGED_ACTION);
        surfaceFilter.addAction(NotificationManager.ACTION_INTERRUPTION_FILTER_CHANGED);
        if (i >= 33) {
            registerReceiver(this.surfaceChangeReceiver, surfaceFilter, Context.RECEIVER_EXPORTED);
        } else {
            registerReceiver(this.surfaceChangeReceiver, surfaceFilter);
        }
        syncPackageChangeReceiver(launcherPrefOn);
    }

    @Override // android.app.Activity
    public final void onDestroy() {
        isAppInForeground = false;
        if (this.timeChangeReceiver != null) {
            try {
                unregisterReceiver(this.timeChangeReceiver);
            } catch (Exception ignored) {
            }
            this.timeChangeReceiver = null;
        }
        if (this.surfaceChangeReceiver != null) {
            try {
                unregisterReceiver(this.surfaceChangeReceiver);
            } catch (Exception ignored) {
            }
            this.surfaceChangeReceiver = null;
        }
        syncPackageChangeReceiver(false);
        this.packageChangeReceiver = null;
        if (Build.VERSION.SDK_INT >= 33 && this.backCallback != null) {
            getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback(this.backCallback);
            this.backCallback = null;
            this.isBackCallbackRegistered = false;
        }
        ValueCallback valueCallback = this.filePathCallback;
        if (valueCallback != null) {
            valueCallback.onReceiveValue(null);
        }
        final SoundPool poolToRelease;
        final AudioTrack oldTrackPrimary;
        final AudioTrack oldTrackSecondary;
        unregisterAudioDeviceCallback();
        synchronized (this.tapSoundLock) {
            poolToRelease = this.tapSoundPool;
            oldTrackPrimary = this.fallbackTrackPrimary;
            oldTrackSecondary = this.fallbackTrackSecondary;
            this.tapSoundPool = null;
            this.fallbackTrackPrimary = null;
            this.fallbackTrackSecondary = null;
            this.fallbackTrackSampleRate = 0;
            this.cachedTapPcmPrimary = null;
            this.cachedTapPcmSecondary = null;
            this.cachedTapPcmSampleRate = 0;
            this.tapSoundIdPrimary = 0;
            this.tapSoundIdSecondary = 0;
            this.tapSoundIdPrimer = 0;
            this.tapSoundLoadedPrimary = false;
            this.tapSoundLoadedSecondary = false;
            this.tapSoundLoadedPrimer = false;
            this.tapSoundLoading = false;
            this.tapSoundLoadingSinceMs = 0L;
            this.lastTapStreamId = 0;
            this.pendingTapPlayAtMs = 0L;
        }
        if (poolToRelease != null) {
            try {
                poolToRelease.release();
            } catch (Exception ignored) {
            }
        }
        if (oldTrackPrimary != null) {
            try {
                oldTrackPrimary.release();
            } catch (Exception ignored) {
            }
        }
        if (oldTrackSecondary != null) {
            try {
                oldTrackSecondary.release();
            } catch (Exception ignored) {
            }
        }
        HandlerThread audioThread = this.tapAudioThread;
        this.tapAudioThread = null;
        this.tapAudioHandler = null;
        if (audioThread != null) {
            if (Build.VERSION.SDK_INT >= 18) {
                audioThread.quitSafely();
            } else {
                audioThread.quit();
            }
        }
        WebView webView = this.webView;
        if (webView != null) {
            webView.removeJavascriptInterface("RutinitasAndroid");
            this.webView.stopLoading();
            this.webView.destroy();
        }
        this.bgExecutor.shutdownNow();
        if (this.nativeUiController != null) {
            this.nativeUiController.destroyQuranWebView();
        }
        if (this.coreEngineClient != null) {
            this.coreEngineClient.close();
            this.coreEngineClient = null;
        }
        if (this.backupManager != null) {
            this.backupManager.shutdownGracefully();
        }
        super.onDestroy();
    }

    @Override // android.app.Activity
    public final void onRequestPermissionsResult(int i, String[] strArr, int[] iArr) {
        String str;
        super.onRequestPermissionsResult(i, strArr, iArr);
        if (i != 4101) {
            if (i == 4102) {
                refreshSurfacePermissionState();
                if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") == 0
                        && this.isLockScreenActive && this.lockScreenTitle != null
                        && getSurfacePrefs().getBoolean("notification_enabled", true)) {
                    updateOngoingNotification();
                }
                return;
            }
            if (i == REQ_GPS_PERMISSION) {
                boolean granted = checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == PackageManager.PERMISSION_GRANTED
                        || checkSelfPermission("android.permission.ACCESS_COARSE_LOCATION") == PackageManager.PERMISSION_GRANTED;
                if (granted) {
                    detectGpsLocationForNativeUi();
                } else {
                    showUiToast(pickText(this, "Izin lokasi ditolak.", "Location permission denied."), true);
                }
                return;
            }
            if (i == 4105) {
                refreshSurfacePermissionState();
                if (this.webView != null) {
                    this.webView.evaluateJavascript("if(window.__onAndroidAppResume)window.__onAndroidAppResume();", null);
                }
                if (this.nativeUiController != null) {
                    this.nativeUiController.onResume();
                }
                return;
            }
            return;
        }
        boolean z = checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == 0 || checkSelfPermission("android.permission.ACCESS_COARSE_LOCATION") == 0;
        GeolocationPermissions.Callback callback = this.geoCallback;
        if (callback != null && (str = this.geoOrigin) != null) {
            callback.invoke(str, z, false);
        }
        this.geoCallback = null;
        this.geoOrigin = null;
    }

    @Override // android.app.Activity
    public final void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            runBg(() -> {
                if (isFinishing() || isDestroyed()) {
                    return;
                }
                refreshAudioFeedbackState();
                refreshSurfacePermissionState();
                primeTapSoundPoolAsync(false);
                runOnUiThread(() -> {
                    if (!isFinishing() && !isDestroyed()) {
                        if (this.nativeUiController != null) {
                            this.nativeUiController.refreshSurfaceState();
                        }
                        if (this.webView != null) {
                            this.webView.evaluateJavascript("if(window.__onAndroidSurfaceCheck)window.__onAndroidSurfaceCheck();", null);
                        }
                    }
                });
            });
        }
    }

    @Override // android.app.Activity
    public final void onPause() {
        isAppInForeground = false;
        this.audioStateMayBeStale = true;
        this.hasBeenPausedForAudio = true;
        if (this.webView != null) {
            this.webView.evaluateJavascript("if(window.__onAndroidFlushBackup)window.__onAndroidFlushBackup();", null);
        }
        if (this.coreEngineClient != null) {
            this.coreEngineClient.flushBackupAsync();
        }
        if (this.nativeUiController != null && this.nativeUiController.getQuranWebViewHolder() != null) {
            this.nativeUiController.getQuranWebViewHolder().onHostPause();
        }
        SoundPool pool;
        synchronized (this.tapSoundLock) {
            pool = this.tapSoundPool;
        }
        if (pool != null) {
            try {
                pool.autoPause();
            } catch (Exception ignored) {
            }
        }
        super.onPause();
    }

    @Override // android.app.Activity
    protected final void onStop() {
        if (this.webView != null && !isDestroyed()) {
            this.webView.evaluateJavascript("if(window.__onAndroidFlushBackup)window.__onAndroidFlushBackup();", null);
        }
        if (this.coreEngineClient != null) {
            this.coreEngineClient.flushBackupAsync();
        }
        super.onStop();
    }

    // [LAUNCHER-READY] Handle system Home button presses and pinned shortcut confirmations cleanly.
    @Override // android.app.Activity
    protected final void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null) {
            handlePinShortcutIntent(intent);
            if (intent.hasCategory(Intent.CATEGORY_HOME)) {
                if (this.nativeAppDrawer != null && this.nativeAppDrawer.isShowing()) {
                    this.nativeAppDrawer.hide();
                }
                if (this.webView != null) {
                    this.webView.evaluateJavascript("if(window.__onAndroidHomeIntent)window.__onAndroidHomeIntent();", null);
                }
                if (this.nativeUiController != null) {
                    this.nativeUiController.handleHomeIntent();
                }
            }
        }
    }

    @Override // android.app.Activity
    public final void onResume() {
        isAppInForeground = true;
        this.audioStateMayBeStale = true;
        final boolean wasPaused = this.hasBeenPausedForAudio;
        this.hasBeenPausedForAudio = false;
        super.onResume();
        boolean launcherPrefOn = getSurfacePrefs().getBoolean(PREF_LAUNCHER_MODE_ENABLED, false);
        if (launcherPrefOn) {
            syncPackageChangeReceiver(true);
            if (this.awaitingHomePickerResult || android.os.SystemClock.elapsedRealtime() >= this.ignorePkgChangeUntilMs) {
                refreshLauncherRoleStateAsync();
            }
            if (this.cachedInstalledAppsJson == null && Boolean.TRUE.equals(this.cachedDefaultHomeApp)) {
                refreshInstalledAppsCacheAsync(false);
            }
        } else {
            this.cachedDefaultHomeApp = Boolean.FALSE;
            this.cachedLauncherModeEnabled = Boolean.FALSE;
            syncPackageChangeReceiver(false);
        }
        // [LOCKSCREEN-DEFAULT-OFF] Match default false on fresh install
        applyLockScreenSetting(getSurfacePrefs().getBoolean("lockscreen_enabled", false), false);
        runBg(() -> {
            if (isFinishing() || isDestroyed()) {
                return;
            }
            refreshAudioFeedbackState();
            refreshSurfacePermissionState();
            primeTapSoundPoolAsync(wasPaused);
            runOnUiThread(() -> {
                if (isFinishing() || isDestroyed()) {
                    return;
                }
                boolean z = Build.VERSION.SDK_INT < 33 || checkSelfPermission("android.permission.POST_NOTIFICATIONS") == 0;
                NotificationManager notificationManager = getCachedNotificationManager();
                if (this.isLockScreenActive && this.lockScreenTitle != null && getSurfacePrefs().getBoolean("notification_enabled", true) && z && notificationManager != null && notificationManager.areNotificationsEnabled()) {
                    updateOngoingNotification();
                }
                if (this.webView != null) {
                    this.webView.evaluateJavascript("if(window.__onAndroidAppResume)window.__onAndroidAppResume();", null);
                }
                if (this.nativeUiController != null) {
                    this.nativeUiController.onResume();
                    if (this.nativeUiController.getQuranWebViewHolder() != null) {
                        boolean qActive = this.nativeUiController.getActiveTab() == com.rutinitas.hafiz.ui.compose.NavTab.QURAN;
                        this.nativeUiController.getQuranWebViewHolder().onHostResume(qActive);
                    }
                }
            });
        });
    }

    @Override // android.app.Activity, android.content.ComponentCallbacks2
    public final void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (level >= TRIM_MEMORY_BACKGROUND
                || level == TRIM_MEMORY_RUNNING_LOW
                || level == TRIM_MEMORY_RUNNING_CRITICAL) {
            if (this.nativeUiController != null
                    && this.nativeUiController.getActiveTab() != com.rutinitas.hafiz.ui.compose.NavTab.QURAN) {
                this.nativeUiController.evictQuranWebView();
            }
        }
    }
}
