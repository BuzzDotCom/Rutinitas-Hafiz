package com.rutinitas.hafiz;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;
import com.rutinitas.hafiz.R;

/* JADX INFO: compiled from: r8-map-id-5c458ee2a56990e4d9e55d0fb0827a3bd74b6ca0376d690a22b39c4bf5556454 */
/* JADX INFO: loaded from: classes.dex */
public final class RoutineWidgetProvider extends AppWidgetProvider {
    public static void a(Context context) {
        AppWidgetManager appWidgetManager = AppWidgetManager.getInstance(context);
        int[] appWidgetIds = appWidgetManager.getAppWidgetIds(new ComponentName(context, (Class<?>) RoutineWidgetProvider.class));
        if (appWidgetIds.length == 0) {
            return;
        }
        SharedPreferences sharedPreferences = context.getSharedPreferences("routine_surfaces", 0);
        boolean z = sharedPreferences.getBoolean("widget_enabled", false);
        RemoteViews remoteViews = new RemoteViews(context.getPackageName(), R.layout.routine_widget);
        remoteViews.setTextViewText(R.id.routineWidgetTitle, z ? sharedPreferences.getString("widget_title", "Rutinitas Hafiz") : "Rutinitas Hafiz");
        remoteViews.setTextViewText(R.id.routineWidgetText, z ? sharedPreferences.getString("widget_text", "Buka untuk melihat rutinitas hari ini.") : "Widget belum aktif. Aktifkan dari menu Sistem di aplikasi.");
        remoteViews.setOnClickPendingIntent(R.id.routineWidgetRoot, PendingIntent.getActivity(context, 4201, new Intent(context, (Class<?>) MainActivity.class), 201326592));
        appWidgetManager.updateAppWidget(appWidgetIds, remoteViews);
    }

    @Override // android.appwidget.AppWidgetProvider
    public final void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] iArr) {
        a(context);
    }
}
