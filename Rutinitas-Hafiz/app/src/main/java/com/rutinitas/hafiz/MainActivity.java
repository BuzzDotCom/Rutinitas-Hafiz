package com.rutinitas.hafiz;

import android.app.Activity;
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
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.content.res.Configuration;
import android.graphics.drawable.ColorDrawable;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.SoundPool;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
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
import com.rutinitas.hafiz.bridge.RutinitasJsBridge;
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
import org.json.JSONArray;
import org.json.JSONObject;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class MainActivity extends Activity {
    public static final /* synthetic */ int r = 0;
    public static final int COLOR_BG_DARK = 0xFF0F1612;
    public static final int COLOR_BG_LIGHT = 0xFFF5F7F3;
    public static final String PREF_APP_LANGUAGE = "app_language";
    private static final String PREF_PENDING_BACKUP_NAME = "pending_backup_file_name";
    private static final String PENDING_BACKUP_CACHE_FILE = "pending_backup_export.json";
    private static final String HOME_LAUNCHER_ALIAS = "com.rutinitas.hafiz.HomeLauncherAlias";
    private static final String PREF_LAUNCHER_MODE_ENABLED = "launcher_mode_enabled";
    public static volatile boolean isAppInForeground = false;
    public WebView webView;
    public FrameLayout rootContainer;
    public OnBackInvokedCallback backCallback;
    public boolean isBackCallbackRegistered;
    public ValueCallback filePathCallback;
    public GeolocationPermissions.Callback geoCallback;
    public String geoOrigin;
    public String pendingBackupFileName;
    public String pendingBackupJson;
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
    private AudioManager cachedAudioManager;
    private NotificationManager cachedNotificationManager;
    // [THREAD-SAFETY-SOUNDPOOL] Guard tapSoundPool/tapSoundId/tapSoundLoaded/lastTapFeedbackMs across UI, JavaBridge, and init threads.
    private final Object tapSoundLock = new Object();
    private SoundPool tapSoundPool;
    private volatile int tapSoundId;
    private volatile boolean tapSoundLoaded;
    private long lastTapFeedbackMs;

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
        try {
            Intent homeIntent = new Intent(Intent.ACTION_MAIN);
            homeIntent.addCategory(Intent.CATEGORY_HOME);
            ResolveInfo res = getPackageManager().resolveActivity(homeIntent, PackageManager.MATCH_DEFAULT_ONLY);
            return res != null && res.activityInfo != null && getPackageName().equals(res.activityInfo.packageName);
        } catch (Exception ignored) {
            return false;
        }
    }

    public final boolean isLauncherModeEnabled() {
        try {
            int state = getPackageManager().getComponentEnabledSetting(new ComponentName(this, HOME_LAUNCHER_ALIAS));
            if (state == PackageManager.COMPONENT_ENABLED_STATE_ENABLED) {
                return true;
            }
            if (state == PackageManager.COMPONENT_ENABLED_STATE_DISABLED) {
                return false;
            }
        } catch (Exception ignored) {
        }
        return getSurfacePrefs().getBoolean(PREF_LAUNCHER_MODE_ENABLED, false);
    }

    public final void setLauncherModeEnabled(boolean enabled) {
        getSurfacePrefs().edit().putBoolean(PREF_LAUNCHER_MODE_ENABLED, enabled).apply();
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
                startActivity(new Intent(action).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                return;
            } catch (ActivityNotFoundException ignored) {
            }
        }
        Toast.makeText(
                this,
                pickText(this, "Setelan layar utama tidak tersedia.", "Home screen settings are unavailable."),
                Toast.LENGTH_LONG
        ).show();
    }

    public final String getInstalledAppsJson() {
        try {
            PackageManager pm = getPackageManager();
            Intent queryIntent = new Intent(Intent.ACTION_MAIN);
            queryIntent.addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> resolved = Build.VERSION.SDK_INT >= 33
                    ? pm.queryIntentActivities(queryIntent, PackageManager.ResolveInfoFlags.of(0))
                    : pm.queryIntentActivities(queryIntent, 0);
            String selfPkg = getPackageName();
            Set<String> seenPkgs = new HashSet<>();
            List<String[]> entries = new ArrayList<>();
            if (resolved != null) {
                for (ResolveInfo info : resolved) {
                    if (info == null || info.activityInfo == null) {
                        continue;
                    }
                    String pkg = info.activityInfo.packageName;
                    if (pkg == null || pkg.isEmpty() || selfPkg.equals(pkg) || !seenPkgs.add(pkg)) {
                        continue;
                    }
                    CharSequence rawLabel = info.loadLabel(pm);
                    String label = rawLabel == null ? "" : rawLabel.toString().trim();
                    if (label.isEmpty()) {
                        label = pkg;
                    }
                    entries.add(new String[]{label, pkg});
                }
            }
            Collections.sort(entries, (a, b) -> {
                int cmp = a[0].toLowerCase(Locale.ROOT).compareTo(b[0].toLowerCase(Locale.ROOT));
                return cmp != 0 ? cmp : a[1].compareTo(b[1]);
            });
            JSONArray arr = new JSONArray();
            for (String[] entry : entries) {
                JSONObject obj = new JSONObject();
                obj.put("label", entry[0]);
                obj.put("pkg", entry[1]);
                arr.put(obj);
            }
            return arr.toString();
        } catch (Exception ignored) {
            return "[]";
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

    public final void stagePendingBackup(String fileName, String jsonPayload) throws IOException {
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
                byte[] backupBytes = loadPendingBackupBytes();
                if (backupBytes == null) {
                    Toast.makeText(
                            this,
                            pickText(this, "Data cadangan tidak ditemukan. Silakan ekspor ulang.", "Backup data not found. Please export again."),
                            Toast.LENGTH_LONG
                    ).show();
                } else {
                    try (OutputStream outputStreamOpenOutputStream = getContentResolver().openOutputStream(intent.getData())) {
                        if (outputStreamOpenOutputStream == null) {
                            throw new IllegalStateException("Output stream unavailable");
                        }
                        outputStreamOpenOutputStream.write(backupBytes);
                        Toast.makeText(
                                this,
                                pickText(this, "Cadangan jadwal berhasil disimpan.", "Schedule backup saved."),
                                Toast.LENGTH_SHORT
                        ).show();
                    } catch (Exception unused) {
                        Toast.makeText(
                                this,
                                pickText(this, "Gagal menyimpan cadangan jadwal.", "Failed to save schedule backup."),
                                Toast.LENGTH_LONG
                        ).show();
                    }
                }
            }
            clearPendingBackup();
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
        getWindow().setBackgroundDrawable(new ColorDrawable(color));
        getWindow().setStatusBarColor(color);
        getWindow().setNavigationBarColor(color);
        if (this.rootContainer != null) {
            this.rootContainer.setBackgroundColor(color);
        }
        if (this.webView != null) {
            this.webView.setBackgroundColor(color);
        }
        View decorView = getWindow().getDecorView();
        int lightFlags = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= 26) {
            lightFlags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        int systemUiVisibility = decorView.getSystemUiVisibility();
        int flags = isDark ? (systemUiVisibility & ~lightFlags) : (systemUiVisibility | lightFlags);
        decorView.setSystemUiVisibility(flags);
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

    private File ensureTapClickWavFile() throws Exception {
        File outFile = new File(getCacheDir(), "rutinitas_tap_click_v1.wav");
        final int sampleRate = 44100;
        final int numSamples = 706;
        final int dataSize = numSamples * 2;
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

        double phase = 0.0;
        for (int i = 0; i < numSamples; i++) {
            double t = (double) i / (double) sampleRate;
            double attack = Math.min(1.0, t / 0.0012);
            double release = t > 0.0135 ? Math.max(0.0, (0.016 - t) / 0.0025) : 1.0;
            double env = attack * release * Math.exp(-t * 360.0);
            double freq = 260.0 + 690.0 * Math.exp(-t * 420.0);
            phase += (2.0 * Math.PI * freq) / (double) sampleRate;
            double wave = (Math.sin(phase) * 0.72 + Math.sin(phase * 0.5) * 0.28) * env * 0.58;
            int sample = (int) Math.round(Math.max(-1.0, Math.min(1.0, wave)) * 32767.0);
            writeLeShort(buf, 44 + (i * 2), sample);
        }
        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            fos.write(buf);
        }
        return outFile;
    }

    private void initTapSoundPool() {
        final SoundPool createdPool;
        synchronized (this.tapSoundLock) {
            if (this.tapSoundPool != null || isFinishing() || isDestroyed()) {
                return;
            }
            AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_SONIFICATION)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
            createdPool = new SoundPool.Builder()
                    .setMaxStreams(3)
                    .setAudioAttributes(attrs)
                    .build();
            createdPool.setOnLoadCompleteListener((soundPool, sampleId, status) -> {
                synchronized (this.tapSoundLock) {
                    if (this.tapSoundPool == soundPool && status == 0 && sampleId == this.tapSoundId) {
                        this.tapSoundLoaded = true;
                    }
                }
            });
            this.tapSoundPool = createdPool;
        }
        new Thread(() -> {
            try {
                // Keep file I/O outside tapSoundLock so bridge/UI threads never block on disk.
                File wavFile = ensureTapClickWavFile();
                if (wavFile == null) {
                    return;
                }
                synchronized (this.tapSoundLock) {
                    if (this.tapSoundPool == createdPool && !isFinishing() && !isDestroyed()) {
                        this.tapSoundId = createdPool.load(wavFile.getAbsolutePath(), 1);
                    }
                }
            } catch (Exception ignored) {
            }
        }, "rutinitas-sound-init").start();
    }

    public final void triggerNativeTapFeedback(String mode, boolean isPrimary) {
        if (mode == null || "off".equals(mode) || !isAppInForeground) {
            return;
        }
        final boolean wantHaptic = "haptic".equals(mode) || "both".equals(mode);
        final boolean wantSound = "sound".equals(mode) || "both".equals(mode);
        final long nowMs = android.os.SystemClock.elapsedRealtime();
        synchronized (this.tapSoundLock) {
            if (nowMs - this.lastTapFeedbackMs < 24L) {
                return;
            }
            this.lastTapFeedbackMs = nowMs;
        }

        if (wantSound) {
            AudioManager am = getCachedAudioManager();
            boolean ringerNormal = am == null || am.getRingerMode() == AudioManager.RINGER_MODE_NORMAL;
            boolean dndSilent = false;
            NotificationManager nm = getCachedNotificationManager();
            if (nm != null && Build.VERSION.SDK_INT >= 23) {
                int filter = nm.getCurrentInterruptionFilter();
                dndSilent = filter == NotificationManager.INTERRUPTION_FILTER_NONE
                        || filter == NotificationManager.INTERRUPTION_FILTER_ALARMS;
            }
            if (ringerNormal && !dndSilent) {
                float vol = isPrimary ? 0.52f : 0.40f;
                float rate = isPrimary ? 0.96f : 1.04f;
                synchronized (this.tapSoundLock) {
                    if (this.tapSoundLoaded && this.tapSoundPool != null && this.tapSoundId != 0) {
                        this.tapSoundPool.play(this.tapSoundId, vol, vol, 1, 0, rate);
                    }
                }
            }
        }

        if (wantHaptic && this.webView != null) {
            final int hapticCode = isPrimary
                    ? HapticFeedbackConstants.KEYBOARD_TAP
                    : (Build.VERSION.SDK_INT >= 21 ? HapticFeedbackConstants.CLOCK_TICK : HapticFeedbackConstants.KEYBOARD_TAP);
            runOnUiThread(() -> {
                if (this.webView != null) {
                    this.webView.performHapticFeedback(hapticCode, HapticFeedbackConstants.FLAG_IGNORE_VIEW_SETTING);
                }
            });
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

    @Override // android.app.Activity
    public final void onCreate(Bundle bundle) {
        super.onCreate(bundle);
        initLockScreenWake();
        boolean initialDark = resolveInitialDarkTheme();
        int i = Build.VERSION.SDK_INT;
        FrameLayout frameLayout = new FrameLayout(this);
        this.rootContainer = frameLayout;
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
                MainActivity.this.webView.setPadding(windowInsets.getSystemWindowInsetLeft(), windowInsets.getSystemWindowInsetTop(), windowInsets.getSystemWindowInsetRight(), windowInsets.getSystemWindowInsetBottom());
                return windowInsets;
            }
        });
        setContentView(frameLayout);
        setupWebView();
        // [PERF-DEFER-SOUNDPOOL] Defer SoundPool + WAV disk check until after initial WebView paint.
        this.webView.postDelayed(() -> {
            if (!isFinishing() && !isDestroyed()) {
                initTapSoundPool();
            }
        }, 600L);
        if (i >= 26) {
            ensureOngoingNotificationChannel();
            TimerAlarmReceiver.ensureTimerAlarmChannel(this);
        }
        this.webView.loadUrl("https://appassets.androidplatform.net/assets/Rutinitas.html");
        registerBackCallback();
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
                if (MainActivity.this.webView != null && MainActivity.isAppInForeground) {
                    MainActivity.this.webView.evaluateJavascript("if(window.__onAndroidSurfaceCheck)window.__onAndroidSurfaceCheck();", null);
                }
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
        synchronized (this.tapSoundLock) {
            poolToRelease = this.tapSoundPool;
            this.tapSoundPool = null;
            this.tapSoundId = 0;
            this.tapSoundLoaded = false;
            if (poolToRelease != null) {
                try {
                    poolToRelease.release();
                } catch (Exception ignored) {
                }
            }
        }
        WebView webView = this.webView;
        if (webView != null) {
            webView.removeJavascriptInterface("RutinitasAndroid");
            this.webView.stopLoading();
            this.webView.destroy();
        }
        super.onDestroy();
    }

    @Override // android.app.Activity
    public final void onRequestPermissionsResult(int i, String[] strArr, int[] iArr) {
        String str;
        super.onRequestPermissionsResult(i, strArr, iArr);
        if (i != 4101) {
            if (i == 4102 && checkSelfPermission("android.permission.POST_NOTIFICATIONS") == 0) {
                if (this.isLockScreenActive && this.lockScreenTitle != null && getSurfacePrefs().getBoolean("notification_enabled", true)) {
                    updateOngoingNotification();
                }
                return;
            }
            if (i == 4105) {
                if (this.webView != null) {
                    this.webView.evaluateJavascript("if(window.__onAndroidAppResume)window.__onAndroidAppResume();", null);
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
        if (hasFocus && this.webView != null) {
            this.webView.evaluateJavascript("if(window.__onAndroidSurfaceCheck)window.__onAndroidSurfaceCheck();", null);
        }
    }

    @Override // android.app.Activity
    public final void onPause() {
        isAppInForeground = false;
        super.onPause();
    }

    // [LAUNCHER-READY] Handle system Home button presses cleanly without reloading WebView.
    @Override // android.app.Activity
    protected final void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        if (intent != null && intent.hasCategory(Intent.CATEGORY_HOME) && this.webView != null) {
            this.webView.evaluateJavascript("if(window.__onAndroidHomeIntent)window.__onAndroidHomeIntent();", null);
        }
    }

    @Override // android.app.Activity
    public final void onResume() {
        isAppInForeground = true;
        super.onResume();
        // [LOCKSCREEN-DEFAULT-OFF] Match default false on fresh install
        applyLockScreenSetting(getSurfacePrefs().getBoolean("lockscreen_enabled", false), false);
        boolean z = Build.VERSION.SDK_INT < 33 || checkSelfPermission("android.permission.POST_NOTIFICATIONS") == 0;
        NotificationManager notificationManager = getCachedNotificationManager();
        if (this.isLockScreenActive && this.lockScreenTitle != null && getSurfacePrefs().getBoolean("notification_enabled", true) && z && notificationManager != null && notificationManager.areNotificationsEnabled()) {
            updateOngoingNotification();
        }
        if (this.webView != null) {
            this.webView.evaluateJavascript("if(window.__onAndroidAppResume)window.__onAndroidAppResume();", null);
        }
    }
}
