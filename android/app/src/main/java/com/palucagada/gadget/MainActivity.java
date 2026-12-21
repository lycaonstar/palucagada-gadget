package com.palucagada.gadget;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.atomic.AtomicBoolean;

public class MainActivity extends BridgeActivity {
    private static final int OBSIDIAN_COLOR = Color.parseColor("#0F1218");
    private static final String ALLOWED_OTA_PREFIX = "https://palucagada-gadget.palucagada-gadget.workers.dev/";
    private final AtomicBoolean otaRunning = new AtomicBoolean(false);

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Status bar & navigation bar gelap Obsidian + ikon putih bersih
        // Insets systemBars & keyboard (IME) ditangani 1x oleh Capacitor SystemBars (tanpa double padding)
        getWindow().getDecorView().setBackgroundColor(OBSIDIAN_COLOR);
        WindowInsetsControllerCompat insetsController =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(false);
            insetsController.setAppearanceLightNavigationBars(false);
        }

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.setBackgroundColor(OBSIDIAN_COLOR);
            webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
            webView.addJavascriptInterface(new PalucagadaBridge(), "PalucagadaAndroid");
        }

        // Intercept tombol Back Android agar tidak langsung keluar aplikasi
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().evaluateJavascript(
                        "window.dispatchEvent(new CustomEvent('android:back-pressed'));",
                        null
                    );
                }
            }
        });
    }

    private void emitUpdateProgress(final String state, final int percent, final String message) {
        runOnUiThread(() -> {
            if (getBridge() == null || getBridge().getWebView() == null) return;
            try {
                JSONObject detail = new JSONObject();
                detail.put("state", state);
                detail.put("percent", percent);
                detail.put("message", message != null ? message : "");
                String js = "window.dispatchEvent(new CustomEvent('android:update-progress', { detail: "
                    + detail.toString() + " }));";
                getBridge().getWebView().evaluateJavascript(js, null);
            } catch (Exception ignored) {
            }
        });
    }

    private static byte[] fetchBytes(String targetUrl) throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(targetUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(25000);
            conn.setUseCaches(false);
            conn.setRequestProperty("Cache-Control", "no-cache");
            conn.setRequestProperty("User-Agent", "PalucagadaGadget-Android");
            int code = conn.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) {
                throw new Exception("HTTP " + code + " saat mengambil " + targetUrl);
            }
            try (InputStream in = conn.getInputStream();
                 ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[16384];
                int len;
                while ((len = in.read(buf)) != -1) {
                    out.write(buf, 0, len);
                }
                return out.toByteArray();
            }
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static void deleteRecursively(File target) {
        if (target == null || !target.exists()) return;
        if (target.isDirectory()) {
            File[] children = target.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        target.delete();
    }

    public class PalucagadaBridge {
        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(() -> finish());
        }

        @JavascriptInterface
        public void applyOtaUpdate(final String rawManifestUrl) {
            if (rawManifestUrl == null || !rawManifestUrl.trim().startsWith(ALLOWED_OTA_PREFIX)) {
                emitUpdateProgress("error", 0, "Sumber pembaruan tidak diizinkan.");
                return;
            }
            if (!otaRunning.compareAndSet(false, true)) {
                return;
            }

            final String manifestUrl = rawManifestUrl.trim();
            emitUpdateProgress("downloading", 3, "Memeriksa paket pembaruan...");

            new Thread(() -> {
                File tmpDir = null;
                try {
                    String sep = manifestUrl.contains("?") ? "&" : "?";
                    byte[] manifestBytes = fetchBytes(manifestUrl + sep + "t=" + System.currentTimeMillis());
                    JSONObject manifest = new JSONObject(new String(manifestBytes, StandardCharsets.UTF_8));
                    String version = manifest.optString("version", "").trim();
                    JSONArray files = manifest.optJSONArray("files");

                    if (version.isEmpty() || files == null || files.length() == 0) {
                        throw new Exception("Daftar file pembaruan tidak valid.");
                    }

                    String safeVersion = version.replaceAll("[^a-zA-Z0-9._-]", "_");
                    File otaRoot = new File(getFilesDir(), "ota");
                    if (!otaRoot.exists()) otaRoot.mkdirs();

                    tmpDir = new File(otaRoot, safeVersion + ".tmp");
                    deleteRecursively(tmpDir);
                    if (!tmpDir.mkdirs()) {
                        throw new Exception("Gagal menyiapkan folder pembaruan.");
                    }

                    String baseCanonical = tmpDir.getCanonicalPath() + File.separator;
                    int total = files.length();
                    for (int i = 0; i < total; i++) {
                        String relPath = files.optString(i, "").trim();
                        if (relPath.isEmpty() || relPath.startsWith("/") || relPath.contains("..") || relPath.contains("\\")) {
                            throw new Exception("Path file pembaruan tidak valid: " + relPath);
                        }

                        File destFile = new File(tmpDir, relPath);
                        if (!destFile.getCanonicalPath().startsWith(baseCanonical)) {
                            throw new Exception("Path file keluar dari direktori aman.");
                        }

                        File parent = destFile.getParentFile();
                        if (parent != null && !parent.exists()) {
                            parent.mkdirs();
                        }

                        byte[] fileData = fetchBytes(ALLOWED_OTA_PREFIX + relPath);
                        try (FileOutputStream fos = new FileOutputStream(destFile)) {
                            fos.write(fileData);
                            fos.flush();
                        }

                        int pct = 5 + (int) (((i + 1) * 92L) / total);
                        emitUpdateProgress(
                            "downloading",
                            Math.min(97, pct),
                            "Mengunduh pembaruan v" + version + " (" + Math.min(97, pct) + "%)..."
                        );
                    }

                    File indexFile = new File(tmpDir, "index.html");
                    if (!indexFile.exists() || indexFile.length() == 0) {
                        throw new Exception("Paket pembaruan tidak lengkap (index.html hilang).");
                    }

                    File finalDir = new File(otaRoot, safeVersion);
                    deleteRecursively(finalDir);
                    if (!tmpDir.renameTo(finalDir)) {
                        throw new Exception("Gagal mengaktifkan paket pembaruan.");
                    }
                    tmpDir = null;

                    // Simpan path OTA ke SharedPreferences resmi Capacitor agar permanen setelah app ditutup
                    SharedPreferences prefs = getSharedPreferences(
                        com.getcapacitor.plugin.WebView.WEBVIEW_PREFS_NAME,
                        Activity.MODE_PRIVATE
                    );
                    prefs.edit()
                        .putString(com.getcapacitor.plugin.WebView.CAP_SERVER_PATH, finalDir.getAbsolutePath())
                        .commit();

                    // Bersihkan folder OTA versi lama untuk hemat memori HP
                    File[] siblings = otaRoot.listFiles();
                    if (siblings != null) {
                        for (File s : siblings) {
                            if (!s.getAbsolutePath().equals(finalDir.getAbsolutePath())) {
                                deleteRecursively(s);
                            }
                        }
                    }

                    emitUpdateProgress("applying", 100, "Update 100% selesai! Membuka v" + version + "...");

                    final String activePath = finalDir.getAbsolutePath();
                    runOnUiThread(() -> {
                        if (getBridge() != null) {
                            if (getBridge().getWebView() != null) {
                                getBridge().getWebView().clearCache(true);
                            }
                            getBridge().setServerBasePath(activePath);
                        }
                    });
                } catch (Exception e) {
                    if (tmpDir != null) {
                        deleteRecursively(tmpDir);
                    }
                    emitUpdateProgress(
                        "error",
                        0,
                        "Gagal mengunduh update: " + (e.getMessage() != null ? e.getMessage() : "Periksa koneksi internet.")
                    );
                } finally {
                    otaRunning.set(false);
                }
            }).start();
        }

        @JavascriptInterface
        public void printDocument(final String jobName) {
            runOnUiThread(() -> {
                try {
                    if (getBridge() == null || getBridge().getWebView() == null) return;
                    PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                    if (printManager == null) return;
                    String safeJob = (jobName != null && !jobName.trim().isEmpty())
                        ? jobName.trim()
                        : "PALUCAGADA-GADGET-QR";
                    PrintDocumentAdapter adapter =
                        getBridge().getWebView().createPrintDocumentAdapter(safeJob);
                    printManager.print(safeJob, adapter, new PrintAttributes.Builder().build());
                } catch (Exception e) {
                    Toast.makeText(
                        MainActivity.this,
                        "Gagal membuka dialog cetak: " + e.getMessage(),
                        Toast.LENGTH_SHORT
                    ).show();
                }
            });
        }

        @JavascriptInterface
        public void openExternalUrl(final String url) {
            if (url == null) return;
            final String clean = url.trim();
            if (!clean.startsWith("https://") && !clean.startsWith("http://")) return;
            runOnUiThread(() -> {
                try {
                    Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(clean));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(intent);
                } catch (Exception e) {
                    Toast.makeText(
                        MainActivity.this,
                        "Gagal membuka browser: " + e.getMessage(),
                        Toast.LENGTH_SHORT
                    ).show();
                }
            });
        }

        @JavascriptInterface
        public String saveCsvFile(final String filename, final String content) {
            String safeName = (filename != null && !filename.trim().isEmpty())
                ? filename.replaceAll("[^a-zA-Z0-9._-]", "_")
                : "palucagada-backup.csv";
            if (!safeName.toLowerCase().endsWith(".csv")) {
                safeName = safeName + ".csv";
            }
            byte[] bytes = (content != null ? content : "").getBytes(StandardCharsets.UTF_8);

            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                    values.put(MediaStore.Downloads.MIME_TYPE, "text/csv");
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);

                    ContentResolver resolver = getContentResolver();
                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        return "ERR:Gagal membuat file di folder Downloads.";
                    }
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) return "ERR:Gagal menulis file CSV.";
                        out.write(bytes);
                        out.flush();
                    }
                } else {
                    File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                    if (dir == null) return "ERR:Penyimpanan tidak tersedia.";
                    if (!dir.exists()) dir.mkdirs();
                    File outFile = new File(dir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                }

                final String savedLabel = "Downloads/" + safeName;
                runOnUiThread(() -> Toast.makeText(
                    MainActivity.this,
                    "Backup CSV tersimpan di " + savedLabel,
                    Toast.LENGTH_LONG
                ).show());
                return "OK:" + savedLabel;
            } catch (Exception e) {
                return "ERR:" + (e.getMessage() != null ? e.getMessage() : "Gagal menyimpan CSV.");
            }
        }
    }
}
