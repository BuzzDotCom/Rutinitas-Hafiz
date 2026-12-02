package com.rutinitas.hafiz;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/* JADX INFO: loaded from: classes.dex */
public class ScreenWakeReceiver extends BroadcastReceiver {
    @Override // android.content.BroadcastReceiver
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !"android.intent.action.SCREEN_ON".equals(intent.getAction())) {
            return;
        }
        if (!context.getSharedPreferences("routine_surfaces", 0).getBoolean("lockscreen_enabled", true)) {
            return;
        }
        Intent intent2 = new Intent(context, (Class<?>) MainActivity.class);
        intent2.addFlags(872415232);
        context.startActivity(intent2);
    }
}
