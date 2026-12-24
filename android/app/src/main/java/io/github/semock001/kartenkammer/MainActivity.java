package io.github.semock001.kartenkammer;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;

/**
 * Hülle um die Webseite. Die Dateien liegen in der App (assets/www) und kommen unter einer
 * eigenen https-Adresse an, die es im Netz nicht gibt. So gelten dieselben Regeln wie im Browser.
 * Die Seite spricht über „kkNative“ mit der Hülle. Nur die Seite selbst sieht diese Brücke:
 * Importierte Pakete laufen in abgeschotteten Rahmen ohne eigene Herkunft.
 */
public class MainActivity extends Activity {
    private static final String HOST = WebViewAssetLoader.DEFAULT_DOMAIN;
    private static final String ORIGIN = "https://" + HOST;
    private static final int PICK_FILE = 1;
    static final int ASK_RIGHTS = 2, ASK_BLUETOOTH = 3;

    private WebView web;
    private FrameLayout root;
    private JavaScriptReplyProxy page;
    private ValueCallback<Uri[]> filePick;
    private Bluetooth bluetooth;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(R.color.night));
        root.setOnApplyWindowInsetsListener(MainActivity::fit);
        setContentView(root);
        bluetooth = new Bluetooth(this, this::tell);
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) || browserVersion() < 100) { tooOld(); return; }
        open();
    }

    /** Ab Android 15 zeichnen Apps unter Uhr und Gestenleiste. Der Rand bleibt hier frei. */
    private static WindowInsets fit(View v, WindowInsets in) {
        if (Build.VERSION.SDK_INT >= 30) {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
            v.setPadding(i.left, i.top, i.right, i.bottom);
            return WindowInsets.CONSUMED;
        }
        v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
        return in.consumeSystemWindowInsets();
    }

    /** Fassung der eingebauten Browser-Komponente. Sie kommt über den Play Store und ist auch auf älteren Handys meist aktuell. */
    private int browserVersion() {
        PackageInfo p = WebViewCompat.getCurrentWebViewPackage(this);
        try { return Integer.parseInt(p.versionName.split("\\.")[0]); } catch (RuntimeException e) { return 999; }   // eigener Zählstil: einfach versuchen
    }

    private void tooOld() {
        TextView t = new TextView(this);
        t.setText(R.string.old_webview); t.setTextSize(18); t.setPadding(48, 96, 48, 48);
        root.addView(t);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void open() {
        web = new WebView(this);
        web.setBackgroundColor(getColor(R.color.night));
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);   // Schriftgröße stellt die App selbst ein
        WebView.setWebContentsDebuggingEnabled(!"release".equals(BuildConfig.BUILD_TYPE));
        WebViewAssetLoader files = new WebViewAssetLoader.Builder().addPathHandler("/", this::file).build();
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) { return files.shouldInterceptRequest(r.getUrl()); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (HOST.equals(r.getUrl().getHost())) return false;
                String scheme = r.getUrl().getScheme();
                if ("https".equals(scheme) || "http".equals(scheme) || "mailto".equals(scheme)) show(new Intent(Intent.ACTION_VIEW, r.getUrl()));
                return true;
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                bluetooth.closeAll(); page = null; root.removeView(web); web.destroy(); open();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
                if (filePick != null) filePick.onReceiveValue(null);
                filePick = cb;
                try { startActivityForResult(p.createIntent(), PICK_FILE); } catch (RuntimeException e) { filePick = null; return false; }
                return true;
            }
        });
        WebViewCompat.addWebMessageListener(web, "kkNative", Collections.singleton(ORIGIN), (v, msg, from, main, reply) -> {
            if (!main || msg.getData() == null) return;
            page = reply;
            try { hear(new JSONObject(msg.getData())); } catch (JSONException e) { /* Unlesbares überhören */ }
        });
        root.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        web.loadUrl(ORIGIN + "/index.html");
    }

    private static final Map<String, String> TYPES = new HashMap<>();
    static {
        String[] t = { "html", "text/html", "js", "text/javascript", "mjs", "text/javascript", "css", "text/css", "json", "application/json", "webmanifest", "application/manifest+json",
            "png", "image/png", "webp", "image/webp", "svg", "image/svg+xml", "jpg", "image/jpeg", "woff2", "font/woff2", "ogg", "audio/ogg", "mp3", "audio/mpeg", "wav", "audio/wav",
            "md", "text/plain", "txt", "text/plain", "zip", "application/zip" };
        for (int i = 0; i < t.length; i += 2) TYPES.put(t[i], t[i + 1]);
    }

    private WebResourceResponse file(String path) {
        String name = path.isEmpty() ? "index.html" : path;
        String type = TYPES.get(name.substring(name.lastIndexOf('.') + 1));
        if (type == null) type = "application/octet-stream";
        boolean text = type.startsWith("text/") || type.contains("json") || type.contains("svg");
        Map<String, String> head = new HashMap<>();
        head.put("Cache-Control", "no-cache");
        head.put("Access-Control-Allow-Origin", "*");   // abgeschottete Rahmen haben keine Herkunft
        try { return new WebResourceResponse(type, text ? "utf-8" : null, 200, "OK", head, getAssets().open("www/" + name)); }
        catch (IOException e) { return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", head, new java.io.ByteArrayInputStream(new byte[0])); }
    }

    /** Nachricht von der Seite. */
    private void hear(JSONObject m) throws JSONException {
        switch (m.optString("t")) {
            case "hello":
                bluetooth.closeAll();   // neue Seite, alte Verbindungen gehören niemandem mehr
                tell(new JSONObject().put("t", "hello").put("version", BuildConfig.VERSION_NAME).put("sdk", Build.VERSION.SDK_INT).put("bluetooth", bluetooth.state()));
                break;
            case "awake":
                if (m.optBoolean("on")) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON); else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                break;
            case "share":
                show(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, m.optString("text")), null));
                break;
            case "settings":
                show(new Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)));
                break;
            default: bluetooth.hear(m);
        }
    }

    /** Nachricht an die Seite, aus jedem Thread. */
    private void tell(JSONObject m) {
        runOnUiThread(() -> { if (page != null) try { page.postMessage(m.toString()); } catch (RuntimeException e) { /* Seite ist weg */ } });
    }

    private void show(Intent i) { try { startActivity(i); } catch (RuntimeException e) { /* keine passende App */ } }

    /** Zurück schließt zuerst, was in der Seite offen ist. Danach geht die App in den Hintergrund. */
    @SuppressLint("GestureBackNavigation")
    @Override
    public void onBackPressed() {
        if (web == null) { super.onBackPressed(); return; }
        web.evaluateJavascript("!!(globalThis.kkBack && kkBack())", done -> { if (!"true".equals(done)) moveTaskToBack(true); });
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        if (code == PICK_FILE && filePick != null) { filePick.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data)); filePick = null; }
        else if (code == ASK_BLUETOOTH) bluetooth.asked();
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] names, int[] results) { if (code == ASK_RIGHTS) bluetooth.asked(); }

    @Override
    protected void onDestroy() {
        bluetooth.closeAll();
        if (web != null) { root.removeView(web); web.destroy(); web = null; }
        super.onDestroy();
    }
}
