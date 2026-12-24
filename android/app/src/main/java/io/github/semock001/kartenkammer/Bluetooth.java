package io.github.semock001.kartenkammer;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothServerSocket;
import android.bluetooth.BluetoothSocket;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.function.Consumer;
import java.util.zip.Deflater;
import java.util.zip.DeflaterOutputStream;
import java.util.zip.Inflater;
import java.util.zip.InflaterInputStream;

/**
 * Tische über Bluetooth Low Energy, ohne Koppeln.
 *
 * Finden:     Der Gastgeber funkt eine kurze Kennung: Fassung, Kanal, Spiel, Plätze, Tischnummer. Der Name steht in der Antwort auf die Suche.
 * Verbinden:  L2CAP-Kanal (ab Android 10). Darüber läuft je Richtung ein gepackter Strom aus Länge + Text.
 *
 * Der Inhalt der Nachrichten ist hier egal. Um Spiel und Regeln kümmert sich die Seite (app/lokal/).
 */
@SuppressLint("MissingPermission")   // Rechte werden in ask() geholt
class Bluetooth {
    private static final ParcelUuid SERVICE = ParcelUuid.fromString("6b617274-656e-6b61-6d6d-657200000001");
    private static final int VERSION = 1, NAME_ID = 0xFFFF, MAX_NAME = 27, MAX_TEXT = 1 << 20, MAX_QUEUE = 500, MAX_LINES = 12, WAIT_CONNECT = 12_000;

    private final Activity app;
    private final Consumer<JSONObject> page;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final BluetoothAdapter radio;
    private final Map<Integer, Line> lines = new HashMap<>();
    private final Map<String, BluetoothDevice> found = new HashMap<>();
    private int next = 1;
    private JSONObject asking;
    private BluetoothServerSocket door;
    private AdvertiseCallback sign;
    private ScanCallback search;

    Bluetooth(Activity app, Consumer<JSONObject> page) {
        this.app = app; this.page = page;
        BluetoothManager m = app.getSystemService(BluetoothManager.class);
        radio = m == null ? null : m.getAdapter();
    }

    /** "ok", "old" (Android zu alt), "none" (kein Bluetooth LE). */
    String state() {
        if (radio == null || !app.getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE)) return "none";
        return Build.VERSION.SDK_INT < 29 ? "old" : "ok";
    }

    void hear(JSONObject m) throws JSONException {
        switch (m.optString("t")) {
            case "ask": ask(m); break;
            case "offer": offer(m); break;
            case "unoffer": unoffer(); break;
            case "search": search(m.optBoolean("on")); break;
            case "connect": connect(m.optString("id")); break;
            case "send": { Line l = lines.get(m.optInt("c")); if (l != null) l.send(m.optString("d")); break; }
            case "close": { Line l = lines.get(m.optInt("c")); if (l != null) l.finish(); break; }
            default:
        }
    }

    private JSONObject msg(String t, Object... more) {
        JSONObject o = new JSONObject();
        try { o.put("t", t); for (int i = 0; i < more.length; i += 2) o.put((String) more[i], more[i + 1]); } catch (JSONException e) { throw new IllegalStateException(e); }
        return o;
    }

    // --- Rechte und Einschalten ------------------------------------------------

    private static String[] rights() {
        return Build.VERSION.SDK_INT >= 31 ? new String[] { Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_ADVERTISE, Manifest.permission.BLUETOOTH_CONNECT }
            : new String[] { Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION };
    }
    private boolean allowed() { for (String r : rights()) if (app.checkSelfPermission(r) != PackageManager.PERMISSION_GRANTED) return false; return true; }

    /** Holt Rechte, schaltet Bluetooth ein und meldet {t:'asked', ok, why}. for: 'offer' oder 'search'. */
    private void ask(JSONObject m) {
        if (!"ok".equals(state())) { page.accept(msg("asked", "ok", false, "why", state())); return; }
        asking = m;
        boolean location = Build.VERSION.SDK_INT < 31 && "search".equals(m.optString("for"));   // Anbieten geht dort ohne Nachfrage
        if (Build.VERSION.SDK_INT >= 31 || location) if (!allowed()) { app.requestPermissions(rights(), MainActivity.ASK_RIGHTS); return; }
        asked();
    }

    void asked() {
        JSONObject m = asking; if (m == null) return;
        boolean needs = Build.VERSION.SDK_INT >= 31 || "search".equals(m.optString("for"));
        String why = null;
        if (needs && !allowed()) why = "denied";
        else if (!radio.isEnabled()) {
            if (!m.optBoolean("on")) {
                try { m.put("on", true); app.startActivityForResult(new Intent(BluetoothAdapter.ACTION_REQUEST_ENABLE), MainActivity.ASK_BLUETOOTH); return; } catch (JSONException | RuntimeException e) { why = "off"; }
            } else why = "off";
        } else if (Build.VERSION.SDK_INT < 31 && "search".equals(m.optString("for")) && !app.getSystemService(LocationManager.class).isLocationEnabled()) why = "location";
        asking = null;
        JSONObject back = msg("asked", "ok", why == null);
        if (why != null) try { back.put("why", why); } catch (JSONException e) { /* geht nicht schief */ }
        page.accept(back);
    }

    // --- Tisch anbieten --------------------------------------------------------

    /** m: name, game (16 Bit), taken, seats, table (8 Hexziffern). Noch einmal aufgerufen ändert es nur das Schild. */
    private void offer(JSONObject m) {
        BluetoothLeAdvertiser ad = radio == null ? null : radio.getBluetoothLeAdvertiser();
        if (Build.VERSION.SDK_INT < 29 || ad == null) { page.accept(msg("offered", "ok", false, "why", "radio")); return; }
        try { if (door == null) { door = radio.listenUsingInsecureL2capChannel(); accept(door); TableService.run(app, true); } }
        catch (IOException | RuntimeException e) { door = null; page.accept(msg("offered", "ok", false, "why", String.valueOf(e.getMessage()))); return; }
        hideSign();
        int psm = door.getPsm(), game = m.optInt("game");
        long table = Long.parseLong(m.optString("table", "0"), 16);
        byte[] card = { VERSION, (byte) (psm >> 8), (byte) psm, (byte) (game >> 8), (byte) game, (byte) (m.optInt("taken") << 4 | m.optInt("seats") & 15), (byte) (table >> 24), (byte) (table >> 16), (byte) (table >> 8), (byte) table };
        AdvertiseSettings how = new AdvertiseSettings.Builder().setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY).setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH).setConnectable(true).setTimeout(0).build();
        sign = new AdvertiseCallback() {
            @Override public void onStartSuccess(AdvertiseSettings s) { if (sign == this) page.accept(msg("offered", "ok", true)); }
            @Override public void onStartFailure(int code) { if (sign == this) page.accept(msg("offered", "ok", false, "why", "advertise " + code)); }
        };
        try {
            ad.startAdvertising(how, new AdvertiseData.Builder().addServiceData(SERVICE, card).build(), new AdvertiseData.Builder().addManufacturerData(NAME_ID, cut(m.optString("name"))).build(), sign);
        } catch (RuntimeException e) { page.accept(msg("offered", "ok", false, "why", String.valueOf(e.getMessage()))); }
    }

    /** Kürzt auf MAX_NAME Bytes, ohne ein Zeichen zu zerteilen. */
    private static byte[] cut(String s) {
        while (s.getBytes(StandardCharsets.UTF_8).length > MAX_NAME) s = s.substring(0, s.offsetByCodePoints(s.length(), -1));
        return s.getBytes(StandardCharsets.UTF_8);
    }

    private void accept(BluetoothServerSocket here) {
        new Thread(() -> {
            while (true) {
                BluetoothSocket s;
                try { s = here.accept(); } catch (IOException e) { return; }
                ui.post(() -> {
                    if (door != here || lines.size() >= MAX_LINES) { shut(s); return; }
                    Line l = new Line(next++); lines.put(l.id, l);
                    page.accept(msg("joined", "c", l.id));
                    l.start(s);
                });
            }
        }, "kk-door").start();
    }

    private void hideSign() {
        if (sign == null) return;
        AdvertiseCallback old = sign; sign = null;
        try { BluetoothLeAdvertiser ad = radio.getBluetoothLeAdvertiser(); if (ad != null) ad.stopAdvertising(old); } catch (RuntimeException e) { /* schon aus */ }
    }
    private void unoffer() {
        hideSign();
        if (door != null) { BluetoothServerSocket d = door; door = null; try { d.close(); } catch (IOException e) { /* egal */ } }
        rest();
    }

    // --- Tische finden ---------------------------------------------------------

    private void search(boolean on) {
        BluetoothLeScanner eye = radio == null ? null : radio.getBluetoothLeScanner();
        if (search != null) { ScanCallback old = search; search = null; try { if (eye != null) eye.stopScan(old); } catch (RuntimeException e) { /* schon aus */ } }
        if (!on) return;
        if (eye == null) { page.accept(msg("searching", "ok", false, "why", "off")); return; }
        search = new ScanCallback() {
            @Override public void onScanResult(int type, ScanResult r) { if (search == this) seen(r); }
            @Override public void onBatchScanResults(List<ScanResult> all) { for (ScanResult r : all) if (search == this) seen(r); }
            @Override public void onScanFailed(int code) { if (search == this) { search = null; page.accept(msg("searching", "ok", false, "why", "scan " + code)); } }
        };
        // Ohne Filter: Manche Geräte können nach langen Kennungen nicht im Funkteil filtern.
        try { eye.startScan(null, new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build(), search); page.accept(msg("searching", "ok", true)); }
        catch (RuntimeException e) { search = null; page.accept(msg("searching", "ok", false, "why", String.valueOf(e.getMessage()))); }
    }

    private void seen(ScanResult r) {
        ScanRecord rec = r.getScanRecord(); byte[] card = rec == null ? null : rec.getServiceData(SERVICE);
        if (card == null || card.length < 10) return;
        byte[] name = rec.getManufacturerSpecificData(NAME_ID);
        int psm = (card[1] & 255) << 8 | card[2] & 255;
        String table = String.format("%02x%02x%02x%02x", card[6], card[7], card[8], card[9]), id = table + ":" + psm + ":" + r.getDevice().getAddress();
        found.put(id, r.getDevice());
        page.accept(msg("table", "id", id, "table", table, "v", card[0] & 255, "game", (card[3] & 255) << 8 | card[4] & 255, "taken", (card[5] & 255) >> 4, "seats", card[5] & 15,
            "name", name == null ? "" : new String(name, StandardCharsets.UTF_8), "rssi", r.getRssi()));
    }

    // --- Verbinden -------------------------------------------------------------

    private void connect(String id) {
        BluetoothDevice device = found.get(id);
        Line l = new Line(next++);
        lines.put(l.id, l);
        page.accept(msg("line", "id", id, "c", l.id));
        if (device == null || Build.VERSION.SDK_INT < 29) { l.lost("gone"); return; }
        int psm = Integer.parseInt(id.split(":")[1]);
        TableService.run(app, true);
        new Thread(() -> {
            String why = "failed";
            for (int go = 0; go < 3 && !l.over; go++) {   // Der erste Versuch scheitert bei Bluetooth öfter ohne Grund
                BluetoothSocket s = null;
                try {
                    s = device.createInsecureL2capChannel(psm);
                    BluetoothSocket mine = s; Runnable late = () -> shut(mine);
                    ui.postDelayed(late, WAIT_CONNECT);
                    try { s.connect(); } finally { ui.removeCallbacks(late); }
                    if (l.over) { shut(s); return; }
                    l.start(s); page.accept(msg("open", "c", l.id));
                    return;
                } catch (IOException | RuntimeException e) { why = String.valueOf(e.getMessage()); shut(s); }
                try { Thread.sleep(400L * (go + 1)); } catch (InterruptedException e) { break; }
            }
            l.lost(why);
        }, "kk-connect").start();
    }

    private static void shut(BluetoothSocket s) { if (s != null) try { s.close(); } catch (IOException e) { /* schon zu */ } }

    void closeAll() {
        search(false); unoffer();
        for (Line l : lines.values().toArray(new Line[0])) l.lost("closed");
        found.clear(); rest();
    }

    /** Ohne Tisch und ohne Verbindung braucht es keinen Dienst. */
    private void rest() { if (door == null && lines.isEmpty()) TableService.run(app, false); }

    /** Eine Leitung zu einem anderen Handy. */
    private class Line {
        final int id;
        private final LinkedBlockingQueue<String> out = new LinkedBlockingQueue<>(MAX_QUEUE);
        private static final String END = new String("end");
        private BluetoothSocket socket;
        volatile boolean over;
        Line(int id) { this.id = id; }

        void start(BluetoothSocket s) {
            socket = s;
            new Thread(this::read, "kk-in-" + id).start();
            new Thread(this::write, "kk-out-" + id).start();
        }
        void send(String text) { if (!over && !out.offer(text)) lost("slow"); }
        /** Schickt noch, was wartet, und legt dann auf. */
        void finish() { if (socket == null || !out.offer(END)) lost("closed"); }

        private void read() {
            Inflater z = new Inflater(true);
            try (DataInputStream in = new DataInputStream(new InflaterInputStream(socket.getInputStream(), z, 4096))) {
                while (!over) {
                    int n = in.readInt();
                    if (n < 0 || n > MAX_TEXT) throw new IOException("size");
                    byte[] b = new byte[n]; in.readFully(b);
                    page.accept(msg("data", "c", id, "d", new String(b, StandardCharsets.UTF_8)));
                }
            } catch (IOException | RuntimeException e) { lost("lost"); } finally { z.end(); }
        }
        private void write() {
            Deflater z = new Deflater(Deflater.BEST_COMPRESSION, true);
            try (DataOutputStream o = new DataOutputStream(new DeflaterOutputStream(socket.getOutputStream(), z, 4096, true))) {
                while (!over) {
                    String text = out.take();
                    if (text == END) { Thread.sleep(250); break; }   // dem Funk Zeit lassen
                    byte[] b = text.getBytes(StandardCharsets.UTF_8);
                    o.writeInt(b.length); o.write(b);
                    if (out.isEmpty()) o.flush();
                }
                lost("closed");
            } catch (IOException | RuntimeException | InterruptedException e) { lost("lost"); } finally { z.end(); }
        }
        void lost(String why) {
            synchronized (this) { if (over) return; over = true; }
            out.clear(); out.offer(END); shut(socket);
            page.accept(msg("shut", "c", id, "why", why));
            ui.post(() -> { lines.remove(id); rest(); });
        }
    }
}
