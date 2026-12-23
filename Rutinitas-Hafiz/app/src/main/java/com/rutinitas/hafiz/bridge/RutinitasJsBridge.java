package com.rutinitas.hafiz.bridge;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.FrameLayout;
import android.widget.Toast;
import com.rutinitas.hafiz.MainActivity;
import com.rutinitas.hafiz.TimerAlarmReceiver;


/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class RutinitasJsBridge {
    public final /* synthetic */ MainActivity a;

    public RutinitasJsBridge(MainActivity mainActivity) {
        this.a = mainActivity;
    }

    @JavascriptInterface
    public boolean hasLocationPermission() {
        int i = MainActivity.r;
        return this.a.checkSelfPermission("android.permission.ACCESS_FINE_LOCATION") == PackageManager.PERMISSION_GRANTED;
    }

    @JavascriptInterface
    public boolean isLockScreenSurfaceEnabled() {
        int i = MainActivity.r;
        // [LOCKSCREEN-DEFAULT-OFF] Default false on fresh install
        return this.a.getSurfacePrefs().getBoolean("lockscreen_enabled", false);
    }

    @JavascriptInterface
    public boolean isNotificationSurfaceEnabled() {
        int i = MainActivity.r;
        return this.a.getSurfacePrefs().getBoolean("notification_enabled", true);
    }

    @JavascriptInterface
    public void openOverlaySettings() {
        MainActivity mainActivity = this.a;
        mainActivity.runOnUiThread(() -> {
            try {
                mainActivity.startActivity(new Intent("android.settings.action.MANAGE_OVERLAY_PERMISSION",
                        Uri.parse("package:" + mainActivity.getPackageName())));
            } catch (ActivityNotFoundException unused) {
                mainActivity.startActivity(new Intent("android.settings.APPLICATION_DETAILS_SETTINGS",
                        Uri.fromParts("package", mainActivity.getPackageName(), null)));
            }
        });
    }

    @JavascriptInterface
    public void setLockScreenSurfaceEnabled(boolean z) {
        this.a.runOnUiThread(() -> {
            MainActivity mainActivity = this.a;
            mainActivity.getSurfacePrefs().edit().putBoolean("lockscreen_enabled", z).apply();
            mainActivity.applyLockScreenSetting(z, z);
        });
    }

    @JavascriptInterface
    public boolean isLauncherModeEnabled() {
        return this.a.isLauncherModeEnabled();
    }

    @JavascriptInterface
    public void setLauncherModeEnabled(boolean enabled) {
        this.a.runOnUiThread(() -> this.a.setLauncherModeEnabled(enabled));
    }

    @JavascriptInterface
    public boolean isDefaultHomeApp() {
        return this.a.isDefaultHomeApp();
    }

    @JavascriptInterface
    public void openHomeLauncherSettings() {
        this.a.runOnUiThread(() -> this.a.openHomeLauncherSettings());
    }

    @JavascriptInterface
    public String getInstalledAppsJson() {
        return this.a.getInstalledAppsJson();
    }

    @JavascriptInterface
    public void launchApp(String pkg) {
        this.a.runOnUiThread(() -> this.a.launchApp(pkg));
    }

    @JavascriptInterface
    public boolean isSystemDarkMode() {
        return (this.a.getResources().getConfiguration().uiMode & 48) == 32;
    }



    @JavascriptInterface
    public void openDeviceDateTimeSettings() {
        MainActivity mainActivity = this.a;
        mainActivity.runOnUiThread(() -> {
            try {
                mainActivity.startActivity(new Intent("android.settings.DATE_SETTINGS")
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            } catch (ActivityNotFoundException unused) {
                try {
                    mainActivity.startActivity(new Intent("android.settings.SETTINGS")
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                } catch (ActivityNotFoundException unused2) {
                    Toast.makeText(
                            mainActivity,
                            MainActivity.pickText(mainActivity, "Setelan tanggal dan waktu tidak tersedia.", "Date and time settings are unavailable."),
                            Toast.LENGTH_LONG
                    ).show();
                }
            }
        });
    }

    @JavascriptInterface
    public void openNotificationSettings() {
        MainActivity mainActivity = this.a;
        mainActivity.runOnUiThread(() -> {
            try {
                mainActivity.startActivity(Build.VERSION.SDK_INT >= 26
                        ? new Intent("android.settings.APP_NOTIFICATION_SETTINGS")
                            .putExtra("android.provider.extra.APP_PACKAGE", mainActivity.getPackageName())
                        : new Intent("android.settings.APPLICATION_DETAILS_SETTINGS",
                            Uri.fromParts("package", mainActivity.getPackageName(), null)));
            } catch (ActivityNotFoundException unused) {
                mainActivity.startActivity(new Intent("android.settings.APPLICATION_DETAILS_SETTINGS",
                        Uri.fromParts("package", mainActivity.getPackageName(), null)));
            }
        });
    }

    @JavascriptInterface
    public void setTimerAlarmEnabled(boolean z) {
        MainActivity mainActivity = this.a;
        TimerAlarmReceiver.setTimerAlarmEnabled(mainActivity, z);
        if (!z) {
            TimerAlarmReceiver.cancelAllTimerAlarms(mainActivity);
        }
    }

    @JavascriptInterface
    public void scheduleTimerAlarm(String timerKey, double triggerAtMs, double startedAtMs, String title, String body) {
        if (Double.isNaN(triggerAtMs) || Double.isInfinite(triggerAtMs)
                || Double.isNaN(startedAtMs) || Double.isInfinite(startedAtMs)) {
            return;
        }
        TimerAlarmReceiver.scheduleTimerAlarm(
                this.a,
                timerKey,
                Math.round(triggerAtMs),
                Math.round(startedAtMs),
                title,
                body
        );
    }

    @JavascriptInterface
    public void cancelTimerAlarm(String timerKey) {
        TimerAlarmReceiver.cancelTimerAlarm(this.a, timerKey);
    }

    @JavascriptInterface
    public void cancelAllTimerAlarms() {
        TimerAlarmReceiver.cancelAllTimerAlarms(this.a);
    }

    @JavascriptInterface
    public String consumeFiredTimerAlarms() {
        return TimerAlarmReceiver.consumeFiredTimerAlarms(this.a);
    }

    @JavascriptInterface
    public boolean canScheduleExactAlarms() {
        return TimerAlarmReceiver.canScheduleExactAlarms(this.a);
    }

    @JavascriptInterface
    public boolean canPostNotifications() {
        MainActivity mainActivity = this.a;
        if (Build.VERSION.SDK_INT >= 33
                && mainActivity.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        NotificationManager nm = (NotificationManager) mainActivity.getSystemService(NotificationManager.class);
        return nm != null && nm.areNotificationsEnabled();
    }

    @JavascriptInterface
    public boolean isTimerAlarmChannelBlocked() {
        MainActivity mainActivity = this.a;
        if (Build.VERSION.SDK_INT < 26) {
            return false;
        }
        NotificationManager nm = (NotificationManager) mainActivity.getSystemService(NotificationManager.class);
        if (nm == null) {
            return true;
        }
        NotificationChannel ch = nm.getNotificationChannel(TimerAlarmReceiver.CHANNEL_ID);
        return ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_NONE;
    }

    @JavascriptInterface
    public void requestNotificationPermission() {
        MainActivity mainActivity = this.a;
        mainActivity.runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 33
                    && mainActivity.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED
                    && !mainActivity.hasRequestedTimerAlarmPerm
                    && !mainActivity.getSurfacePrefs().getBoolean("asked_notification_perm", false)) {
                mainActivity.hasRequestedTimerAlarmPerm = true;
                mainActivity.getSurfacePrefs().edit().putBoolean("asked_notification_perm", true).apply();
                mainActivity.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 4105);
                return;
            }
            openNotificationSettings();
        });
    }

    @JavascriptInterface
    public String getAlarmAudioWarning() {
        AudioManager am = (AudioManager) this.a.getSystemService(Context.AUDIO_SERVICE);
        NotificationManager nm = (NotificationManager) this.a.getSystemService(NotificationManager.class);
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
        boolean dndActive = false;
        if (nm != null) {
            int filter = nm.getCurrentInterruptionFilter();
            dndActive = filter != NotificationManager.INTERRUPTION_FILTER_ALL
                    && filter != NotificationManager.INTERRUPTION_FILTER_UNKNOWN;
        }
        boolean silentMode = ringerMode == AudioManager.RINGER_MODE_SILENT
                || ringerMode == AudioManager.RINGER_MODE_VIBRATE;

        if (alarmMuted && mediaMuted) {
            return MainActivity.pickText(
                    this.a,
                    "Volume Media & Alarm 0/bisu. Naikkan volume agar alarm terdengar.",
                    "Media & Alarm volume is 0/muted. Raise volume so the alarm is audible."
            );
        }
        if (alarmMuted) {
            return MainActivity.pickText(
                    this.a,
                    "Volume Alarm Android 0/bisu. Naikkan volume alarm untuk layar mati.",
                    "Android Alarm volume is 0/muted. Raise alarm volume for screen-off alerts."
            );
        }
        if (mediaMuted) {
            return MainActivity.pickText(
                    this.a,
                    "Volume Media Android 0/bisu. Naikkan volume media untuk bunyi di aplikasi.",
                    "Android Media volume is 0/muted. Raise media volume for in-app sound."
            );
        }
        if (dndActive) {
            return MainActivity.pickText(
                    this.a,
                    "Mode Jangan Ganggu (DND) aktif. Alarm bisa dibisukan oleh sistem.",
                    "Do Not Disturb (DND) is active. The alarm may be muted by Android."
            );
        }
        if (silentMode) {
            return MainActivity.pickText(
                    this.a,
                    "Mode Senyap/Getar aktif. Pastikan alarm tidak dibisukan.",
                    "Silent/Vibrate mode is active. Ensure alarms are not muted."
            );
        }
        return "";
    }

    @JavascriptInterface
    public boolean isAlarmVolumeZero() {
        return !getAlarmAudioWarning().isEmpty();
    }

    @JavascriptInterface
    public void openExactAlarmSettings() {
        MainActivity mainActivity = this.a;
        mainActivity.runOnUiThread(() -> {
            if (Build.VERSION.SDK_INT >= 31) {
                try {
                    mainActivity.startActivity(new Intent("android.settings.REQUEST_SCHEDULE_EXACT_ALARM",
                            Uri.parse("package:" + mainActivity.getPackageName())));
                    return;
                } catch (ActivityNotFoundException | SecurityException unused) {
                    // Fallback ke detail aplikasi di bawah
                }
            }
            mainActivity.startActivity(new Intent("android.settings.APPLICATION_DETAILS_SETTINGS",
                    Uri.fromParts("package", mainActivity.getPackageName(), null)));
        });
    }

    @JavascriptInterface
    public void testTimerAlarmNotification() {
        MainActivity mainActivity = this.a;
        mainActivity.runOnUiThread(() -> TimerAlarmReceiver.ensureTimerAlarmChannel(mainActivity));
    }

    @JavascriptInterface
    public void triggerTapFeedback(String mode, boolean isPrimary) {
        this.a.triggerNativeTapFeedback(mode, isPrimary);
    }



    @JavascriptInterface
    public void saveJson(String str, String str2) {
        this.a.runOnUiThread(() -> {
            MainActivity mainActivity = this.a;
            String fileName = (str == null || str.isEmpty()) ? "rutin-schedule.json" : str;
            String jsonPayload = (str2 == null) ? "{}" : str2;
            String safeFileName = fileName.replaceAll("[^A-Za-z0-9._-]", "_");
            try {
                mainActivity.stagePendingBackup(safeFileName, jsonPayload);
            } catch (Exception unused) {
                mainActivity.pendingBackupFileName = safeFileName;
                mainActivity.pendingBackupJson = jsonPayload;
            }
            Intent intent = new Intent("android.intent.action.CREATE_DOCUMENT");
            intent.addCategory("android.intent.category.OPENABLE");
            intent.setType("application/json");
            String title = safeFileName.endsWith(".json") ? safeFileName : safeFileName + ".json";
            intent.putExtra("android.intent.extra.TITLE", title);
            try {
                mainActivity.startActivityForResult(intent, 4104);
            } catch (ActivityNotFoundException unused) {
                mainActivity.clearPendingBackup();
                Toast.makeText(
                        mainActivity,
                        MainActivity.pickText(mainActivity, "Tidak ada penyimpanan berkas yang tersedia.", "No file storage app available."),
                        Toast.LENGTH_SHORT
                ).show();
            }
        });
    }

    @JavascriptInterface
    public void setNotificationSurfaceEnabled(boolean z) {
        this.a.runOnUiThread(() -> {
            MainActivity mainActivity = this.a;
            mainActivity.getSurfacePrefs().edit().putBoolean("notification_enabled", z).apply();
            if (!z) {
                NotificationManager notificationManager = (NotificationManager) mainActivity.getSystemService(NotificationManager.class);
                if (notificationManager != null) {
                    notificationManager.cancel(2401);
                }
                mainActivity.lastNotificationSignature = "";
            } else if (mainActivity.isLockScreenActive && mainActivity.lockScreenTitle != null) {
                if (Build.VERSION.SDK_INT < 33 || mainActivity.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED) {
                    mainActivity.updateOngoingNotification();
                } else if (!mainActivity.hasRequestedNotificationPerm
                        && !mainActivity.getSurfacePrefs().getBoolean("asked_notification_perm", false)) {
                    mainActivity.hasRequestedNotificationPerm = true;
                    mainActivity.getSurfacePrefs().edit().putBoolean("asked_notification_perm", true).apply();
                    mainActivity.requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 4102);
                }
            }
        });
    }

    @JavascriptInterface
    public void setLanguage(String lang) {
        String safeLang = "en".equals(lang) ? "en" : "id";
        this.a.getSurfacePrefs().edit().putString(MainActivity.PREF_APP_LANGUAGE, safeLang).apply();
        this.a.runOnUiThread(() -> {
            this.a.ensureOngoingNotificationChannel();
            TimerAlarmReceiver.ensureTimerAlarmChannel(this.a);
        });
    }

    @JavascriptInterface
    public void setThemePreference(String pref) {
        String safePref = ("dark".equals(pref) || "light".equals(pref) || "system".equals(pref)) ? pref : "system";
        this.a.getSurfacePrefs().edit().putString("theme_preference", safePref).apply();
    }

    @JavascriptInterface
    public void setSystemTheme(boolean z) {
        this.a.runOnUiThread(() -> {
            MainActivity mainActivity = this.a;
            mainActivity.getSurfacePrefs().edit().putBoolean("is_dark_theme", z).apply();
            mainActivity.applyNativeTheme(z);
        });
    }



    @JavascriptInterface
    public void updateLockScreen(final String str, final String str2, final int i, final boolean z, final boolean z2) {
        this.a.runOnUiThread(new Runnable() { // from class: y
            @Override // java.lang.Runnable
            public final void run() {
                MainActivity mainActivity = RutinitasJsBridge.this.a;
                String str3 = str;
                String strTrim = (str3 == null || str3.trim().isEmpty()) ? "Rutinitas Hafiz" : str3.trim();
                String str4 = str2;
                String strTrim2 = str4 == null ? "" : str4.trim();
                int i2 = MainActivity.r;
                boolean z3 = z;
                mainActivity.isLockScreenActive = z3;
                if (z3) {
                    mainActivity.lockScreenTitle = strTrim;
                    mainActivity.lockScreenText = strTrim2;
                    mainActivity.remainingSeconds = Math.max(0, i);
                    mainActivity.hasCountdown = z2;
                    if (mainActivity.getSurfacePrefs().getBoolean("notification_enabled", true)) {
                        if (Build.VERSION.SDK_INT < 33 || mainActivity.checkSelfPermission("android.permission.POST_NOTIFICATIONS") == PackageManager.PERMISSION_GRANTED) {
                            mainActivity.updateOngoingNotification();
                        }
                        return;
                    }
                }
                NotificationManager notificationManager = (NotificationManager) mainActivity.getSystemService(NotificationManager.class);
                if (notificationManager != null) {
                    notificationManager.cancel(2401);
                }
                mainActivity.lastNotificationSignature = "";
            }
        });
    }
}
