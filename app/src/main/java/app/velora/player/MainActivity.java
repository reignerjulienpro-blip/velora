package app.velora.player;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private WebView web;
    private final ExecutorService pool = Executors.newFixedThreadPool(3);

    @SuppressLint({"SetJavaScriptEnabled", "AddJavascriptInterface"})
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        web = new WebView(this);
        web.setBackgroundColor(0xFF0B0C12);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
        web.addJavascriptInterface(new Bridge(), "Native");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
        web.requestFocus();
    }

    private void js(String code) {
        runOnUiThread(() -> web.evaluateJavascript(code, null));
    }

    /** Transmet à l'interface la progression enregistrée par le lecteur. */
    private void flushProgress() {
        SharedPreferences prefs = getSharedPreferences("player", MODE_PRIVATE);
        String progress = prefs.getString("progress", null);
        if (progress != null) {
            js("window.onProgress(" + progress + ")");
            prefs.edit().remove("progress").apply();
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        flushProgress();
        js("window.onPlayerClosed()");
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.appBack()", value -> {
            if (!"true".equals(value)) finish();
        });
    }

    @Override
    protected void onDestroy() {
        pool.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    private class Bridge {
        /** Requêtes HTTP faites côté natif pour éviter les blocages CORS. */
        @JavascriptInterface
        public void fetch(int id, String url) {
            pool.execute(() -> {
                boolean ok = true;
                byte[] body;
                HttpURLConnection c = null;
                try {
                    c = (HttpURLConnection) new URL(url).openConnection();
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(60000);
                    c.setRequestProperty("User-Agent", "Velora/1.0");
                    int code = c.getResponseCode();
                    if (code >= 400) throw new IOException("HTTP " + code);
                    try (InputStream in = c.getInputStream()) {
                        ByteArrayOutputStream out = new ByteArrayOutputStream();
                        byte[] buf = new byte[16384];
                        int n;
                        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                        body = out.toByteArray();
                    }
                } catch (Exception | OutOfMemoryError e) {
                    ok = false;
                    // le message peut contenir l'adresse avec le mot de passe : on ne garde que le type
                    String msg = e.getMessage() != null && e.getMessage().startsWith("HTTP ")
                            ? e.getMessage() : "serveur injoignable (" + e.getClass().getSimpleName() + ")";
                    body = msg.getBytes(StandardCharsets.UTF_8);
                } finally {
                    if (c != null) c.disconnect();
                }
                js("window.onFetch(" + id + "," + ok + ",'" + Base64.encodeToString(body, Base64.NO_WRAP) + "')");
            });
        }

        @JavascriptInterface
        public void play(String payload) {
            runOnUiThread(() -> startActivityForResult(
                    new Intent(MainActivity.this, PlayerActivity.class).putExtra("payload", payload), 1));
        }

        /** Ouvre la bande-annonce dans l'application YouTube de la TV. */
        @JavascriptInterface
        public void trailer(String url) {
            if (!url.startsWith("https://www.youtube.com/")) return;
            runOnUiThread(() -> {
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (ActivityNotFoundException e) {
                    Toast.makeText(MainActivity.this, "Installez l'application YouTube pour voir la bande-annonce",
                            Toast.LENGTH_LONG).show();
                }
            });
        }

        /** Enregistre une vidéo sur la TV. Renvoie un message d'erreur, ou une chaîne vide. */
        @JavascriptInterface
        public String download(String key, String url, String title, String ext) {
            try {
                String name = key.replaceAll("[^A-Za-z0-9]", "_") + "." + ext.replaceAll("[^A-Za-z0-9]", "");
                removeDownload(key);
                File dir = getExternalFilesDir(Environment.DIRECTORY_MOVIES);
                if (dir == null) return "Stockage indisponible";
                DownloadManager.Request request = new DownloadManager.Request(Uri.parse(url))
                        .setTitle(title)
                        .addRequestHeader("User-Agent", "Velora/1.0")
                        .setDestinationInExternalFilesDir(MainActivity.this, Environment.DIRECTORY_MOVIES, name);
                long id = manager().enqueue(request);
                JSONObject all = saved();
                all.put(key, new JSONObject().put("id", id).put("file", new File(dir, name).getAbsolutePath()));
                store(all);
                return "";
            } catch (Exception e) {
                // pas le message d'origine : il peut contenir l'adresse avec le mot de passe
                return "Téléchargement impossible sur cet appareil";
            }
        }

        @JavascriptInterface
        public String downloads() {
            JSONArray out = new JSONArray();
            try {
                JSONObject all = saved();
                for (Iterator<String> keys = all.keys(); keys.hasNext(); ) {
                    String key = keys.next();
                    JSONObject entry = all.getJSONObject(key);
                    File file = new File(entry.getString("file"));
                    String status = "failed";
                    int pct = -1;
                    int reason = 0;
                    try (Cursor c = manager().query(new DownloadManager.Query().setFilterById(entry.getLong("id")))) {
                        if (c != null && c.moveToFirst()) {
                            int code = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                            long done = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                            long total = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                            reason = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                            if (total > 0) pct = (int) (done * 100 / total);
                            if (code == DownloadManager.STATUS_SUCCESSFUL) status = file.exists() ? "ok" : "failed";
                            else if (code == DownloadManager.STATUS_RUNNING) status = "running";
                            else if (code != DownloadManager.STATUS_FAILED) status = "paused";
                        } else if (file.exists()) {
                            // le système a oublié le téléchargement mais le fichier est là
                            status = "failed";
                        }
                    }
                    out.put(new JSONObject().put("key", key).put("status", status).put("pct", pct)
                            .put("reason", reason).put("url", Uri.fromFile(file).toString()));
                }
            } catch (Exception ignored) {
            }
            return out.toString();
        }

        @JavascriptInterface
        public void removeDownload(String key) {
            try {
                JSONObject all = saved();
                JSONObject entry = all.optJSONObject(key);
                if (entry == null) return;
                manager().remove(entry.getLong("id"));
                new File(entry.getString("file")).delete();
                all.remove(key);
                store(all);
            } catch (Exception ignored) {
            }
        }

        private DownloadManager manager() {
            return (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
        }

        private JSONObject saved() throws JSONException {
            return new JSONObject(getSharedPreferences("downloads", MODE_PRIVATE).getString("all", "{}"));
        }

        private void store(JSONObject all) {
            getSharedPreferences("downloads", MODE_PRIVATE).edit().putString("all", all.toString()).commit();
        }

        /** Récupère une progression restée en attente si l'application avait été fermée. */
        @JavascriptInterface
        public void ready() {
            runOnUiThread(MainActivity.this::flushProgress);
        }
    }
}
