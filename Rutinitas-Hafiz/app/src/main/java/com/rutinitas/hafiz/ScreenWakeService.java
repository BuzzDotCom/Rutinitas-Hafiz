package com.rutinitas.hafiz;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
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
            NotificationChannel notificationChannel = new NotificationChannel(
                    "rutinitas_lockscreen_service",
                    MainActivity.pickText(this, "Pendengar layar kunci rutinitas", "Lock Screen Routine Listener"),
                    NotificationManager.IMPORTANCE_LOW
            );
            notificationChannel.setShowBadge(false);
            notificationManager.createNotificationChannel(notificationChannel);
        }
        Notification.Builder builder = i >= 26 ? new Notification.Builder(this, "rutinitas_lockscreen_service") : new Notification.Builder(this);
        builder.setContentTitle("Rutinitas Hafiz");
        builder.setContentText(MainActivity.pickText(this, "Aktif untuk tampilan layar kunci", "Active for lock-screen display"));
        builder.setSmallIcon(R.drawable.ic_notification);
        builder.setOngoing(true);
        Notification notificationBuild = builder.build();
        if (i >= 34) {
            startForeground(1001, notificationBuild, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(1001, notificationBuild);
        }
        IntentFilter intentFilter = new IntentFilter("android.intent.action.SCREEN_ON");
        ScreenWakeReceiver screenWakeReceiver = this.screenWakeReceiver;
        if (i >= 33) {
            registerReceiver(screenWakeReceiver, intentFilter, Context.RECEIVER_EXPORTED);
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
