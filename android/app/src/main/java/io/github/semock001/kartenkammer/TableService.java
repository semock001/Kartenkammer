package io.github.semock001.kartenkammer;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;

/** Hält die App wach, solange ein Bluetooth-Tisch offen ist. Sonst friert Android sie ein, sobald jemand kurz eine Nachricht liest. */
public class TableService extends Service {
    private static final String CHANNEL = "table";
    private static boolean want;            // soll laufen
    private static boolean coming;          // Start ist bestellt, onStartCommand kommt noch
    private static TableService running;

    /**
     * Nur aus dem Hauptthread aufrufen. Einen bestellten Dienst darf man nicht wieder abbestellen, bevor
     * er sich gemeldet hat, sonst beendet Android die ganze App. Deshalb hört er dann von selbst auf.
     */
    static void run(Context c, boolean on) {
        want = on;
        if (on) {
            if (running != null || coming) return;
            coming = true;
            try { c.startForegroundService(new Intent(c, TableService.class)); } catch (RuntimeException e) { coming = false; }   // aus dem Hintergrund nicht erlaubt
        } else if (running != null) { running.stopSelf(); running = null; }
    }

    @Override
    public int onStartCommand(Intent i, int flags, int id) {
        coming = false; running = this;
        NotificationManager m = getSystemService(NotificationManager.class);
        m.createNotificationChannel(new NotificationChannel(CHANNEL, getString(R.string.table_channel), NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_table).setContentTitle(getString(R.string.table_open)).setContentText(getString(R.string.table_back)).setContentIntent(open).setOngoing(true).build();
        try { if (Build.VERSION.SDK_INT >= 29) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE); else startForeground(1, n); } catch (RuntimeException e) { want = false; }
        if (!want) { running = null; stopSelf(); }
        return START_NOT_STICKY;
    }
    @Override public void onDestroy() { if (running == this) running = null; super.onDestroy(); }
    @Override public IBinder onBind(Intent i) { return null; }
}
