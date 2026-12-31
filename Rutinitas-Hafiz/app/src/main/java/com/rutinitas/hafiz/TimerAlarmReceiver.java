package com.rutinitas.hafiz;

import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioTrack;
import android.media.MediaPlayer;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

public class TimerAlarmReceiver extends BroadcastReceiver {
    public static final String PREFS_NAME = "routine_alarms";
    public static final String KEY_ENABLED = "timer_alarm_enabled";
    public static final String KEY_SCHEDULED = "scheduled_alarms_json";
    public static final String KEY_FIRED_IDS = "fired_alarm_ids";
    private static final String KEY_POSTED_IDS = "posted_notif_ids";

    private static final String LEGACY_CHANNEL_V1 = "timer_alarm_v1";
    private static final String LEGACY_CHANNEL_V2 = "timer_alarm_v2";
    public static final String CHANNEL_ID = "timer_alarm_v3";
    private static final String CHIME_WAV_FILE = "rutinitas_timer_chime_v3.wav";

    public static final String ACTION_TIMER_ALARM = "com.rutinitas.hafiz.ACTION_TIMER_ALARM";
    private static final String ACTION_EXACT_ALARM_CHANGED = "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED";

    private static final String EXTRA_TIMER_KEY = "timer_key";
    private static final String EXTRA_STARTED_AT_MS = "started_at_ms";
    private static final String EXTRA_TRIGGER_AT_MS = "trigger_at_ms";
    private static final String EXTRA_TITLE = "alarm_title";
    private static final String EXTRA_BODY = "alarm_body";
    private static final String EXTRA_NOTIF_ID = "notif_id";

    private static final int MIN_NOTIF_ID = 3100;
    private static final int MAX_FIRED_HISTORY = 32;

    private static final Object LOCK = new Object();
    private static final Object AUDIO_LOCK = new Object();
    private static final ExecutorService CHIME_EXECUTOR = Executors.newSingleThreadExecutor(r -> {
        Thread t = new Thread(r, "TimerChimeThread");
        t.setDaemon(true);
        return t;
    });
    private static volatile AudioTrack activeChimeTrack = null;
    private static volatile MediaPlayer activeMediaPlayer = null;
    private static volatile CountDownLatch activePlaybackLatch = null;

    private static SharedPreferences getPrefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, 0);
    }

    private static int getAlarmId(String timerKey) {
        if (timerKey == null) {
            return MIN_NOTIF_ID;
        }
        return MIN_NOTIF_ID + (timerKey.hashCode() & 0x3fff);
    }

    // [ALARM-ID-COLLISION-GUARD] Probe within the 14-bit range so concurrent keys never overwrite each other.
    private static int allocateUniqueAlarmId(JSONObject scheduled, String timerKey) {
        int baseOffset = (timerKey == null ? 0 : timerKey.hashCode()) & 0x3fff;
        for (int step = 0; step <= 0x3fff; step++) {
            int candidate = MIN_NOTIF_ID + ((baseOffset + step) & 0x3fff);
            boolean used = false;
            Iterator<String> keys = scheduled.keys();
            while (keys.hasNext()) {
                String k = keys.next();
                if (k.equals(timerKey)) {
                    continue;
                }
                JSONObject item = scheduled.optJSONObject(k);
                if (item != null && item.optInt("id", -1) == candidate) {
                    used = true;
                    break;
                }
            }
            if (!used) {
                return candidate;
            }
        }
        return MIN_NOTIF_ID + baseOffset;
    }

    private static Uri getFallbackSoundUri() {
        Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
        if (soundUri == null) {
            soundUri = Settings.System.DEFAULT_NOTIFICATION_URI;
        }
        return soundUri;
    }

    public static void ensureTimerAlarmChannel(Context context) {
        if (context == null || Build.VERSION.SDK_INT < 26) {
            return;
        }
        NotificationManager nm = (NotificationManager) context.getSystemService(NotificationManager.class);
        if (nm == null) {
            return;
        }
        if (nm.getNotificationChannel(LEGACY_CHANNEL_V1) != null) {
            nm.deleteNotificationChannel(LEGACY_CHANNEL_V1);
        }
        if (nm.getNotificationChannel(LEGACY_CHANNEL_V2) != null) {
            nm.deleteNotificationChannel(LEGACY_CHANNEL_V2);
        }
        NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                MainActivity.pickText(context, "Alarm Selesai Timer", "Timer Finished Alarm"),
                NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(MainActivity.pickText(
                context,
                "Notifikasi dan bunyi lonceng saat timer aktivitas selesai",
                "Notification and chime sound when an activity timer finishes"
        ));
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setSound(null, null);
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[]{0L, 180L, 100L, 180L, 120L, 320L});
        channel.enableLights(true);
        nm.createNotificationChannel(channel);
    }

    public static boolean isTimerAlarmEnabled(Context context) {
        if (context == null) {
            return true;
        }
        synchronized (LOCK) {
            return getPrefs(context).getBoolean(KEY_ENABLED, true);
        }
    }

    public static void setTimerAlarmEnabled(Context context, boolean enabled) {
        if (context == null) {
            return;
        }
        synchronized (LOCK) {
            getPrefs(context).edit().putBoolean(KEY_ENABLED, enabled).commit();
        }
    }

    public static boolean canScheduleExactAlarms(Context context) {
        if (Build.VERSION.SDK_INT < 31) {
            return true;
        }
        if (context == null) {
            return false;
        }
        AlarmManager am = (AlarmManager) context.getApplicationContext().getSystemService(Context.ALARM_SERVICE);
        return am != null && am.canScheduleExactAlarms();
    }

    private static JSONObject readScheduledMap(SharedPreferences prefs) {
        String raw = prefs.getString(KEY_SCHEDULED, "{}");
        if (raw == null || raw.trim().isEmpty()) {
            return new JSONObject();
        }
        try {
            return new JSONObject(raw);
        } catch (JSONException ignored) {
            return new JSONObject();
        }
    }

    private static PendingIntent buildBroadcastPendingIntent(
            Context context,
            String timerKey,
            int id,
            long startedAtMs,
            long triggerAtMs,
            String title,
            String body,
            int flags
    ) {
        Intent intent = new Intent(context, TimerAlarmReceiver.class);
        intent.setAction(ACTION_TIMER_ALARM);
        intent.setData(Uri.fromParts("rutinitas-timer", timerKey, null));
        intent.putExtra(EXTRA_TIMER_KEY, timerKey);
        intent.putExtra(EXTRA_STARTED_AT_MS, startedAtMs);
        intent.putExtra(EXTRA_TRIGGER_AT_MS, triggerAtMs);
        intent.putExtra(EXTRA_TITLE, title);
        intent.putExtra(EXTRA_BODY, body);
        intent.putExtra(EXTRA_NOTIF_ID, id);
        return PendingIntent.getBroadcast(context, id, intent, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void cancelPendingIntentInternal(Context context, AlarmManager am, String key, int id) {
        PendingIntent pi = buildBroadcastPendingIntent(
                context, key, id, 0L, 0L, "", "", PendingIntent.FLAG_NO_CREATE
        );
        if (pi != null) {
            if (am != null) {
                am.cancel(pi);
            }
            pi.cancel();
        }
    }

    private static void scheduleWithAlarmManager(
            Context context,
            AlarmManager am,
            String timerKey,
            int id,
            long triggerAtMs,
            long startedAtMs,
            String title,
            String body
    ) {
        PendingIntent pi = buildBroadcastPendingIntent(
                context,
                timerKey,
                id,
                startedAtMs,
                triggerAtMs,
                title,
                body,
                PendingIntent.FLAG_CANCEL_CURRENT
        );
        if (pi == null || am == null) {
            return;
        }
        boolean canExact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
        if (canExact) {
            try {
                Intent showIntent = new Intent(context, MainActivity.class)
                        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                PendingIntent showPi = PendingIntent.getActivity(
                        context,
                        id,
                        showIntent,
                        PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
                );
                AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(triggerAtMs, showPi);
                am.setAlarmClock(info, pi);
                return;
            } catch (SecurityException ignored) {
                try {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                    return;
                } catch (SecurityException ignored2) {
                    // Fallback ke inexact allow-while-idle
                }
            }
        }
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
    }

    public static void scheduleTimerAlarm(
            Context context,
            String timerKey,
            long triggerAtMs,
            long startedAtMs,
            String title,
            String body
    ) {
        if (context == null || timerKey == null || timerKey.trim().isEmpty()) {
            return;
        }
        Context appContext = context.getApplicationContext();
        String key = timerKey.trim();
        String safeTitle = MainActivity.truncateText(title, MainActivity.pickText(appContext, "Timer Selesai", "Timer Finished"), 48);
        String safeBody = MainActivity.truncateText(body, MainActivity.pickText(appContext, "Waktu aktivitas telah berakhir.", "Activity time has ended."), 120);
        if (triggerAtMs <= System.currentTimeMillis() || startedAtMs <= 0L) {
            cancelTimerAlarm(appContext, key);
            return;
        }
        synchronized (LOCK) {
            SharedPreferences prefs = getPrefs(appContext);
            if (!prefs.getBoolean(KEY_ENABLED, true)) {
                return;
            }
            ensureTimerAlarmChannel(appContext);
            AlarmManager am = (AlarmManager) appContext.getSystemService(Context.ALARM_SERVICE);
            if (am == null) {
                return;
            }
            boolean canExact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
            JSONObject scheduled = readScheduledMap(prefs);
            JSONObject existing = scheduled.optJSONObject(key);
            int id = (existing != null && existing.optInt("id", 0) >= MIN_NOTIF_ID)
                    ? existing.optInt("id")
                    : allocateUniqueAlarmId(scheduled, key);

            if (existing != null
                    && existing.optLong("triggerAtMs", -1L) == triggerAtMs
                    && existing.optLong("startedAtMs", -1L) == startedAtMs
                    && safeTitle.equals(existing.optString("title", ""))
                    && safeBody.equals(existing.optString("body", ""))
                    && existing.optBoolean("canExact", false) == canExact) {
                PendingIntent existingPi = buildBroadcastPendingIntent(
                        appContext, key, id, startedAtMs, triggerAtMs, safeTitle, safeBody, PendingIntent.FLAG_NO_CREATE
                );
                if (existingPi != null) {
                    return;
                }
            }

            try {
                JSONObject entry = new JSONObject();
                entry.put("id", id);
                entry.put("triggerAtMs", triggerAtMs);
                entry.put("startedAtMs", startedAtMs);
                entry.put("title", safeTitle);
                entry.put("body", safeBody);
                entry.put("canExact", canExact);
                scheduled.put(key, entry);
                prefs.edit().putString(KEY_SCHEDULED, scheduled.toString()).commit();
            } catch (JSONException ignored) {
                return;
            }
            scheduleWithAlarmManager(appContext, am, key, id, triggerAtMs, startedAtMs, safeTitle, safeBody);
        }
    }

    public static void stopActiveChime() {
        synchronized (AUDIO_LOCK) {
            MediaPlayer mp = activeMediaPlayer;
            activeMediaPlayer = null;
            if (mp != null) {
                try {
                    if (mp.isPlaying()) {
                        mp.stop();
                    }
                } catch (IllegalStateException ignored) {
                }
            }
            AudioTrack track = activeChimeTrack;
            activeChimeTrack = null;
            if (track != null) {
                try {
                    track.pause();
                    track.flush();
                } catch (IllegalStateException ignored) {
                }
            }
            CountDownLatch latch = activePlaybackLatch;
            activePlaybackLatch = null;
            if (latch != null) {
                latch.countDown();
            }
        }
    }

    public static void cancelTimerAlarm(Context context, String timerKey) {
        if (context == null || timerKey == null || timerKey.trim().isEmpty()) {
            return;
        }
        Context appContext = context.getApplicationContext();
        String key = timerKey.trim();
        synchronized (LOCK) {
            SharedPreferences prefs = getPrefs(appContext);
            JSONObject scheduled = readScheduledMap(prefs);
            JSONObject existing = scheduled.optJSONObject(key);
            int id = existing != null ? existing.optInt("id", getAlarmId(key)) : getAlarmId(key);
            AlarmManager am = (AlarmManager) appContext.getSystemService(Context.ALARM_SERVICE);
            cancelPendingIntentInternal(appContext, am, key, id);
            NotificationManager nm = (NotificationManager) appContext.getSystemService(NotificationManager.class);
            if (nm != null) {
                nm.cancel(id);
            }
            if (existing != null) {
                scheduled.remove(key);
                prefs.edit().putString(KEY_SCHEDULED, scheduled.toString()).commit();
            }
        }
    }

    public static void cancelAllTimerAlarms(Context context) {
        if (context == null) {
            return;
        }
        stopActiveChime();
        Context appContext = context.getApplicationContext();
        synchronized (LOCK) {
            SharedPreferences prefs = getPrefs(appContext);
            JSONObject scheduled = readScheduledMap(prefs);
            AlarmManager am = (AlarmManager) appContext.getSystemService(Context.ALARM_SERVICE);
            NotificationManager nm = (NotificationManager) appContext.getSystemService(NotificationManager.class);
            Iterator<String> keys = scheduled.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                JSONObject item = scheduled.optJSONObject(key);
                int id = item != null ? item.optInt("id", getAlarmId(key)) : getAlarmId(key);
                cancelPendingIntentInternal(appContext, am, key, id);
                if (nm != null) {
                    nm.cancel(id);
                }
            }
            if (nm != null) {
                try {
                    JSONArray posted = new JSONArray(prefs.getString(KEY_POSTED_IDS, "[]"));
                    for (int i = 0; i < posted.length(); i++) {
                        int postedId = posted.optInt(i, -1);
                        if (postedId >= MIN_NOTIF_ID) {
                            nm.cancel(postedId);
                        }
                    }
                } catch (JSONException ignored) {
                }
            }
            prefs.edit().remove(KEY_SCHEDULED).remove(KEY_POSTED_IDS).commit();
        }
    }

    public static String consumeFiredTimerAlarms(Context context) {
        if (context == null) {
            return "[]";
        }
        Context appContext = context.getApplicationContext();
        synchronized (LOCK) {
            SharedPreferences prefs = getPrefs(appContext);
            String raw = prefs.getString(KEY_FIRED_IDS, "[]");
            if (raw == null || raw.trim().isEmpty() || "[]".equals(raw.trim())) {
                return "[]";
            }
            prefs.edit().remove(KEY_FIRED_IDS).commit();
            try {
                return new JSONArray(raw).toString();
            } catch (JSONException ignored) {
                return "[]";
            }
        }
    }

    public static void reschedulePersistedAlarms(Context context) {
        rescheduleInternal(context, false);
    }

    public static boolean handleTimeChanged(Context context) {
        return rescheduleInternal(context, true);
    }

    private static boolean rescheduleInternal(Context context, boolean fireExpiredOnTimeJump) {
        if (context == null) {
            return false;
        }
        Context appContext = context.getApplicationContext();
        List<JSONObject> dueToFire = new ArrayList<>();
        synchronized (LOCK) {
            SharedPreferences prefs = getPrefs(appContext);
            if (!prefs.getBoolean(KEY_ENABLED, true)) {
                cancelAllTimerAlarms(appContext);
                return false;
            }
            ensureTimerAlarmChannel(appContext);
            AlarmManager am = (AlarmManager) appContext.getSystemService(Context.ALARM_SERVICE);
            if (am == null) {
                return false;
            }
            boolean canExact = Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms();
            long nowMs = System.currentTimeMillis();
            JSONObject scheduled = readScheduledMap(prefs);
            JSONObject kept = new JSONObject();
            Iterator<String> keys = scheduled.keys();
            while (keys.hasNext()) {
                String key = keys.next();
                JSONObject item = scheduled.optJSONObject(key);
                if (item == null) {
                    continue;
                }
                long triggerAtMs = item.optLong("triggerAtMs", 0L);
                long startedAtMs = item.optLong("startedAtMs", 0L);
                int id = item.optInt("id", getAlarmId(key));
                String title = item.optString("title", MainActivity.pickText(appContext, "Timer Selesai", "Timer Finished"));
                String body = item.optString("body", MainActivity.pickText(appContext, "Waktu aktivitas telah berakhir.", "Activity time has ended."));
                if (triggerAtMs > nowMs && startedAtMs > 0L) {
                    scheduleWithAlarmManager(appContext, am, key, id, triggerAtMs, startedAtMs, title, body);
                    try {
                        item.put("canExact", canExact);
                        kept.put(key, item);
                    } catch (JSONException ignored) {
                    }
                } else if (fireExpiredOnTimeJump && startedAtMs > 0L && triggerAtMs <= nowMs) {
                    cancelPendingIntentInternal(appContext, am, key, id);
                    if (!MainActivity.isAppInForeground) {
                        try {
                            JSONObject dueItem = new JSONObject(item.toString());
                            dueItem.put("key", key);
                            dueItem.put("id", id);
                            dueToFire.add(dueItem);
                        } catch (JSONException ignored) {
                        }
                    }
                } else {
                    cancelPendingIntentInternal(appContext, am, key, id);
                }
            }
            prefs.edit().putString(KEY_SCHEDULED, kept.toString()).commit();
        }

        boolean notifiedAny = false;
        for (JSONObject due : dueToFire) {
            String key = due.optString("key", "");
            int id = due.optInt("id", getAlarmId(key));
            long startedAtMs = due.optLong("startedAtMs", 0L);
            String title = due.optString("title", MainActivity.pickText(appContext, "Timer Selesai", "Timer Finished"));
            String body = due.optString("body", MainActivity.pickText(appContext, "Waktu aktivitas telah berakhir.", "Activity time has ended."));
            if (!key.isEmpty() && tryNotifyAlarm(appContext, id, title, body)) {
                notifiedAny = true;
                if (startedAtMs > 0L) {
                    recordFiredAlarmId(appContext, key + "_" + startedAtMs);
                }
            }
        }
        return notifiedAny;
    }

    private static void recordFiredAlarmId(Context context, String alarmInstanceId) {
        if (alarmInstanceId == null || alarmInstanceId.isEmpty()) {
            return;
        }
        synchronized (LOCK) {
            SharedPreferences prefs = getPrefs(context);
            JSONArray existing = new JSONArray();
            try {
                existing = new JSONArray(prefs.getString(KEY_FIRED_IDS, "[]"));
            } catch (JSONException ignored) {
            }
            JSONArray next = new JSONArray();
            boolean alreadyPresent = false;
            int startIdx = Math.max(0, existing.length() - (MAX_FIRED_HISTORY - 1));
            for (int i = startIdx; i < existing.length(); i++) {
                String val = existing.optString(i, "");
                if (!val.isEmpty()) {
                    if (alarmInstanceId.equals(val)) {
                        alreadyPresent = true;
                    }
                    next.put(val);
                }
            }
            if (!alreadyPresent) {
                next.put(alarmInstanceId);
            }
            prefs.edit().putString(KEY_FIRED_IDS, next.toString()).commit();
        }
    }

    private static void recordPostedNotifId(Context context, int notifId) {
        synchronized (LOCK) {
            SharedPreferences prefs = getPrefs(context);
            JSONArray existing = new JSONArray();
            try {
                existing = new JSONArray(prefs.getString(KEY_POSTED_IDS, "[]"));
            } catch (JSONException ignored) {
            }
            JSONArray next = new JSONArray();
            boolean present = false;
            int startIdx = Math.max(0, existing.length() - 15);
            for (int i = startIdx; i < existing.length(); i++) {
                int val = existing.optInt(i, -1);
                if (val >= MIN_NOTIF_ID) {
                    if (val == notifId) {
                        present = true;
                    }
                    next.put(val);
                }
            }
            if (!present) {
                next.put(notifId);
            }
            prefs.edit().putString(KEY_POSTED_IDS, next.toString()).commit();
        }
    }

    private static boolean tryNotifyAlarm(Context appContext, int notifId, String title, String body) {
        if (Build.VERSION.SDK_INT >= 33
                && appContext.checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
            return false;
        }
        NotificationManager nm = (NotificationManager) appContext.getSystemService(NotificationManager.class);
        if (nm == null || !nm.areNotificationsEnabled()) {
            return false;
        }
        ensureTimerAlarmChannel(appContext);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = nm.getNotificationChannel(CHANNEL_ID);
            if (ch != null && ch.getImportance() == NotificationManager.IMPORTANCE_NONE) {
                return false;
            }
        }
        postAlarmNotification(appContext, nm, notifId, title, body);
        recordPostedNotifId(appContext, notifId);
        return true;
    }

    private static void postAlarmNotification(Context appContext, NotificationManager nm, int notifId, String title, String body) {
        Intent openIntent = new Intent(appContext, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent tapPi = PendingIntent.getActivity(
                appContext,
                notifId,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String safeTitle = MainActivity.truncateText(title, MainActivity.pickText(appContext, "Timer Selesai", "Timer Finished"), 48);
        String safeBody = MainActivity.truncateText(body, MainActivity.pickText(appContext, "Waktu aktivitas telah berakhir.", "Activity time has ended."), 120);

        Notification.Builder builder;
        if (Build.VERSION.SDK_INT >= 26) {
            builder = new Notification.Builder(appContext, CHANNEL_ID);
        } else {
            builder = new Notification.Builder(appContext);
            builder.setPriority(Notification.PRIORITY_HIGH);
            builder.setSound(null, null);
            builder.setVibrate(new long[]{0L, 180L, 100L, 180L, 120L, 320L});
        }

        builder.setSmallIcon(R.drawable.ic_notification)
                .setContentTitle(safeTitle)
                .setContentText(safeBody)
                .setStyle(new Notification.BigTextStyle().bigText(safeBody))
                .setCategory(Notification.CATEGORY_ALARM)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setAutoCancel(true)
                .setWhen(System.currentTimeMillis())
                .setShowWhen(true)
                .setContentIntent(tapPi);

        nm.notify(notifId, builder.build());
    }

    private static short[] synthesizeTimerChimePcm(int sampleRate) {
        int totalSamples = (int) Math.round(1.24 * sampleRate);
        short[] pcm = new short[totalSamples];
        double[][] strikes = {
                {0.00, 880.0, 1760.0, 0.22, 0.16},
                {0.28, 880.0, 1760.0, 0.22, 0.16},
                {0.62, 1174.66, 2349.32, 0.55, 0.20}
        };
        for (double[] s : strikes) {
            double tStart = s[0];
            double f1 = s[1];
            double f2 = s[2];
            double dur = s[3];
            double peak = s[4];
            int startIdx = Math.max(0, (int) Math.round(tStart * sampleRate));
            int endIdx = Math.min(totalSamples, (int) Math.round((tStart + dur + 0.02) * sampleRate));
            for (int i = startIdx; i < endIdx; i++) {
                double dt = (i - startIdx) / (double) sampleRate;
                double env;
                if (dt < 0.015) {
                    env = 0.0001 * Math.pow(peak / 0.0001, dt / 0.015);
                } else if (dt <= dur) {
                    double frac = Math.min(1.0, (dt - 0.015) / Math.max(0.001, dur - 0.015));
                    env = peak * Math.pow(0.0001 / peak, frac);
                } else {
                    env = 0.0001;
                }
                double sine = Math.sin(2.0 * Math.PI * f1 * dt);
                double frac2 = (f2 * dt) - Math.floor(f2 * dt);
                double tri;
                if (frac2 < 0.25) {
                    tri = 4.0 * frac2;
                } else if (frac2 < 0.75) {
                    tri = 2.0 - 4.0 * frac2;
                } else {
                    tri = 4.0 * frac2 - 4.0;
                }
                double sample = (sine + tri) * env;
                double combined = (pcm[i] / 32767.0) + sample;
                if (combined > 0.95) {
                    combined = 0.95;
                } else if (combined < -0.95) {
                    combined = -0.95;
                }
                pcm[i] = (short) Math.round(combined * 32767.0);
            }
        }
        return pcm;
    }

    private static void writeLeInt(byte[] buf, int offset, int val) {
        buf[offset] = (byte) (val & 0xff);
        buf[offset + 1] = (byte) ((val >> 8) & 0xff);
        buf[offset + 2] = (byte) ((val >> 16) & 0xff);
        buf[offset + 3] = (byte) ((val >> 24) & 0xff);
    }

    private static void writeLeShort(byte[] buf, int offset, short val) {
        buf[offset] = (byte) (val & 0xff);
        buf[offset + 1] = (byte) ((val >> 8) & 0xff);
    }

    private static File ensureChimeWavFile(Context appContext, short[] pcm, int sampleRate) throws IOException {
        File cacheDir = appContext.getCacheDir();
        if (cacheDir == null) {
            return null;
        }
        File wavFile = new File(cacheDir, CHIME_WAV_FILE);
        int dataBytes = pcm.length * 2;
        long expectedLen = 44L + dataBytes;
        if (wavFile.exists() && wavFile.length() == expectedLen) {
            return wavFile;
        }
        byte[] header = new byte[44];
        header[0] = 'R';
        header[1] = 'I';
        header[2] = 'F';
        header[3] = 'F';
        writeLeInt(header, 4, 36 + dataBytes);
        header[8] = 'W';
        header[9] = 'A';
        header[10] = 'V';
        header[11] = 'E';
        header[12] = 'f';
        header[13] = 'm';
        header[14] = 't';
        header[15] = ' ';
        writeLeInt(header, 16, 16);
        writeLeShort(header, 20, (short) 1);
        writeLeShort(header, 22, (short) 1);
        writeLeInt(header, 24, sampleRate);
        writeLeInt(header, 28, sampleRate * 2);
        writeLeShort(header, 32, (short) 2);
        writeLeShort(header, 34, (short) 16);
        header[36] = 'd';
        header[37] = 'a';
        header[38] = 't';
        header[39] = 'a';
        writeLeInt(header, 40, dataBytes);

        byte[] pcmBytes = new byte[dataBytes];
        for (int i = 0; i < pcm.length; i++) {
            writeLeShort(pcmBytes, i * 2, pcm[i]);
        }

        File tmpFile = new File(cacheDir, CHIME_WAV_FILE + ".tmp");
        try (FileOutputStream fos = new FileOutputStream(tmpFile)) {
            fos.write(header);
            fos.write(pcmBytes);
            fos.flush();
        }
        if (wavFile.exists() && !wavFile.delete()) {
            // Abaikan jika gagal hapus sebelumnya
        }
        if (!tmpFile.renameTo(wavFile)) {
            return tmpFile;
        }
        return wavFile;
    }

    public static void playCustomChimeAsync(Context context, PendingResult pendingResult, boolean withVibration) {
        if (context == null) {
            if (pendingResult != null) {
                try {
                    pendingResult.finish();
                } catch (Exception ignored) {
                }
            }
            return;
        }
        Context appContext = context.getApplicationContext();
        if (withVibration) {
            try {
                long[] pattern = new long[]{0L, 180L, 100L, 180L, 120L, 320L};
                if (Build.VERSION.SDK_INT >= 31) {
                    android.os.VibratorManager vm = (android.os.VibratorManager) appContext.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                    if (vm != null) {
                        android.os.Vibrator vib = vm.getDefaultVibrator();
                        if (vib != null && vib.hasVibrator()) {
                            vib.vibrate(android.os.VibrationEffect.createWaveform(pattern, -1));
                        }
                    }
                } else {
                    android.os.Vibrator vib = (android.os.Vibrator) appContext.getSystemService(Context.VIBRATOR_SERVICE);
                    if (vib != null && vib.hasVibrator()) {
                        if (Build.VERSION.SDK_INT >= 26) {
                            vib.vibrate(android.os.VibrationEffect.createWaveform(pattern, -1));
                        } else {
                            vib.vibrate(pattern, -1);
                        }
                    }
                }
            } catch (Exception ignored) {
            }
        }
        playChimeAsync(appContext, pendingResult);
    }

    private static void playChimeAsync(Context appContext, PendingResult pendingResult) {
        PowerManager pm = (PowerManager) appContext.getSystemService(Context.POWER_SERVICE);
        final PowerManager.WakeLock wakeLock = pm != null
                ? pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "rutinitas:timer_chime")
                : null;
        if (wakeLock != null) {
            try {
                wakeLock.acquire(3000L);
            } catch (Exception ignored) {
            }
        }
        stopActiveChime();
        CHIME_EXECUTOR.execute(() -> {
            MediaPlayer mp = null;
            AudioTrack track = null;
            boolean playedChime = false;
            try {
                int sampleRate = 44100;
                short[] pcm = synthesizeTimerChimePcm(sampleRate);
                AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                        .build();

                // 1. MediaPlayer dengan WAV persis WebAudio
                try {
                    File wavFile = ensureChimeWavFile(appContext, pcm, sampleRate);
                    if (wavFile != null && wavFile.exists()) {
                        final CountDownLatch done = new CountDownLatch(1);
                        mp = new MediaPlayer();
                        mp.setAudioAttributes(attrs);
                        try (FileInputStream fis = new FileInputStream(wavFile)) {
                            mp.setDataSource(fis.getFD());
                        }
                        mp.setLooping(false);
                        mp.setOnCompletionListener(player -> done.countDown());
                        mp.setOnErrorListener((player, what, extra) -> {
                            done.countDown();
                            return true;
                        });
                        mp.prepare();
                        synchronized (AUDIO_LOCK) {
                            activeMediaPlayer = mp;
                            activePlaybackLatch = done;
                        }
                        mp.start();
                        playedChime = true;
                        done.await(2200L, TimeUnit.MILLISECONDS);
                    }
                } catch (Exception ignored) {
                }

                // 2. Backup AudioTrack MODE_STREAM jika MediaPlayer gagal
                if (!playedChime) {
                    int minBuf = AudioTrack.getMinBufferSize(
                            sampleRate,
                            AudioFormat.CHANNEL_OUT_MONO,
                            AudioFormat.ENCODING_PCM_16BIT
                    );
                    int bufBytes = Math.max(8192, minBuf * 2);
                    AudioFormat format = new AudioFormat.Builder()
                            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                            .setSampleRate(sampleRate)
                            .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                            .build();
                    track = new AudioTrack.Builder()
                            .setAudioAttributes(attrs)
                            .setAudioFormat(format)
                            .setTransferMode(AudioTrack.MODE_STREAM)
                            .setBufferSizeInBytes(bufBytes)
                            .build();
                    if (track.getState() == AudioTrack.STATE_INITIALIZED) {
                        synchronized (AUDIO_LOCK) {
                            activeChimeTrack = track;
                        }
                        track.play();
                        int written = track.write(pcm, 0, pcm.length);
                        if (written > 0) {
                            playedChime = true;
                            Thread.sleep(300L);
                        }
                    }
                }
            } catch (Exception ignored) {
            } finally {
                synchronized (AUDIO_LOCK) {
                    if (activeMediaPlayer == mp) {
                        activeMediaPlayer = null;
                    }
                    if (activeChimeTrack == track) {
                        activeChimeTrack = null;
                    }
                    activePlaybackLatch = null;
                }
                if (mp != null) {
                    try {
                        mp.stop();
                    } catch (IllegalStateException ignored) {
                    }
                    try {
                        mp.release();
                    } catch (Exception ignored) {
                    }
                }
                if (track != null) {
                    try {
                        track.stop();
                    } catch (IllegalStateException ignored) {
                    }
                    try {
                        track.release();
                    } catch (Exception ignored) {
                    }
                }
                if (!playedChime) {
                    try {
                        Uri fallbackUri = getFallbackSoundUri();
                        if (fallbackUri != null) {
                            Ringtone rt = RingtoneManager.getRingtone(appContext, fallbackUri);
                            if (rt != null) {
                                rt.setAudioAttributes(new AudioAttributes.Builder()
                                        .setUsage(AudioAttributes.USAGE_ALARM)
                                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                        .build());
                                rt.play();
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }
                if (wakeLock != null && wakeLock.isHeld()) {
                    try {
                        wakeLock.release();
                    } catch (Exception ignored) {
                    }
                }
                if (pendingResult != null) {
                    try {
                        pendingResult.finish();
                    } catch (Exception ignored) {
                    }
                }
            }
        });
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null || intent.getAction() == null) {
            return;
        }
        String action = intent.getAction();
        if (Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)) {
            if (handleTimeChanged(context)) {
                playChimeAsync(context.getApplicationContext(), goAsync());
            }
            return;
        }
        if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)
                || ACTION_EXACT_ALARM_CHANGED.equals(action)) {
            reschedulePersistedAlarms(context);
            return;
        }
        if (!ACTION_TIMER_ALARM.equals(action)) {
            return;
        }

        String timerKey = intent.getStringExtra(EXTRA_TIMER_KEY);
        long startedAtMs = intent.getLongExtra(EXTRA_STARTED_AT_MS, 0L);
        String title = intent.getStringExtra(EXTRA_TITLE);
        String body = intent.getStringExtra(EXTRA_BODY);
        int notifId = intent.getIntExtra(EXTRA_NOTIF_ID, getAlarmId(timerKey));
        if (timerKey == null || timerKey.isEmpty()) {
            return;
        }

        Context appContext = context.getApplicationContext();
        boolean shouldNotify = false;
        synchronized (LOCK) {
            SharedPreferences prefs = getPrefs(appContext);
            JSONObject scheduled = readScheduledMap(prefs);
            JSONObject entry = scheduled.optJSONObject(timerKey);
            if (entry == null) {
                return;
            }
            if (startedAtMs <= 0L) {
                startedAtMs = entry.optLong("startedAtMs", 0L);
            } else if (entry.optLong("startedAtMs", -1L) != startedAtMs) {
                return;
            }
            if (title == null || title.trim().isEmpty()) {
                title = entry.optString("title", MainActivity.pickText(appContext, "Timer Selesai", "Timer Finished"));
            }
            if (body == null || body.trim().isEmpty()) {
                body = entry.optString("body", MainActivity.pickText(appContext, "Waktu aktivitas telah berakhir.", "Activity time has ended."));
            }
            scheduled.remove(timerKey);
            prefs.edit().putString(KEY_SCHEDULED, scheduled.toString()).commit();

            if (!prefs.getBoolean(KEY_ENABLED, true)) {
                return;
            }
            shouldNotify = !MainActivity.isAppInForeground;
        }

        if (!shouldNotify) {
            return;
        }

        if (tryNotifyAlarm(appContext, notifId, title, body)) {
            if (startedAtMs > 0L) {
                recordFiredAlarmId(appContext, timerKey + "_" + startedAtMs);
            }
            playChimeAsync(appContext, goAsync());
        }
    }
}