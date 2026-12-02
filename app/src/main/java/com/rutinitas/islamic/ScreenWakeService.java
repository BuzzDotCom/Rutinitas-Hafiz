package com.rutinitas.islamic;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.os.IBinder;

/* JADX INFO: loaded from: classes.dex */
public class ScreenWakeService extends Service {
    private ScreenWakeReceiver screenWakeReceiver = new ScreenWakeReceiver();

    @Override // android.app.Service
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override // android.app.Service
    public void onCreate() {
        NotificationManager notificationManager;
        super.onCreate();
        int i = Build.VERSION.SDK_INT;
        if (i >= 26 && (notificationManager = (NotificationManager) getSystemService("notification")) != null) {
            NotificationChannel notificationChannel = new NotificationChannel("rutinitas_lockscreen_service", "Lock Screen Routine Listener", 2);
            notificationChannel.setShowBadge(false);
            notificationManager.createNotificationChannel(notificationChannel);
        }
        Notification.Builder builder = i >= 26 ? new Notification.Builder(this, "rutinitas_lockscreen_service") : new Notification.Builder(this);
        builder.setContentTitle("Rutinitas Islamic");
        builder.setContentText("Aktif untuk tampilan layar kunci");
        builder.setSmallIcon(getApplicationInfo().icon);
        builder.setOngoing(true);
        Notification notificationBuild = builder.build();
        if (i >= 34) {
            startForeground(1001, notificationBuild, 1073741824);
        } else {
            startForeground(1001, notificationBuild);
        }
        IntentFilter intentFilter = new IntentFilter("android.intent.action.SCREEN_ON");
        ScreenWakeReceiver screenWakeReceiver = this.screenWakeReceiver;
        if (i >= 33) {
            registerReceiver(screenWakeReceiver, intentFilter, 2);
        } else {
            registerReceiver(screenWakeReceiver, intentFilter);
        }
    }

    @Override // android.app.Service
    public void onDestroy() {
        try {
            unregisterReceiver(this.screenWakeReceiver);
        } catch (Exception unused) {
        }
        super.onDestroy();
    }

    @Override // android.app.Service
    public int onStartCommand(Intent intent, int flags, int startId) {
        return 1;
    }
}
