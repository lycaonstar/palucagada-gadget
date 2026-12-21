package com.palucagada.gadget;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.widget.Toast;

import androidx.activity.OnBackPressedCallback;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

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
    private final AtomicBoolean updateInProgress = new AtomicBoolean(false);
    private volatile File pendingInstallApk = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Status bar & navigation bar gelap menyatu dengan tema Obsidian + ikon putih bersih
        getWindow().getDecorView().setBackgroundColor(OBSIDIAN_COLOR);
        WindowInsetsControllerCompat insetsController =
            WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(false);
            insetsController.setAppearanceLightNavigationBars(false);
        }

        // Pastikan konten tidak tertutup notch / status bar / navigation bar / keyboard (Android 15+ edge-to-edge)
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(OBSIDIAN_COLOR);
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (view, windowInsets) -> {
                Insets bars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.ime()
                );
                view.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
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

    @Override
    public void onResume() {
        super.onResume();
        // Jika user baru saja mengaktifkan izin "Install unknown apps", langsung lanjutkan dialog Perbarui
        if (pendingInstallApk != null && pendingInstallApk.exists()) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getPackageManager().canRequestPackageInstalls()) {
                File apk = pendingInstallApk;
                pendingInstallApk = null;
                launchApkInstaller(apk);
            }
        }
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

    private void launchApkInstaller(final File apkFile) {
        runOnUiThread(() -> {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        && !getPackageManager().canRequestPackageInstalls()) {
                    pendingInstallApk = apkFile;
                    emitUpdateProgress(
                        "permission_needed",
                        100,
                        "Aktifkan izin 'Izinkan dari sumber ini' lalu tekan Kembali — dialog Update langsung muncul otomatis."
                    );
                    Intent permIntent = new Intent(
                        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getPackageName())
                    );
                    startActivity(permIntent);
                    return;
                }

                Uri apkUri = FileProvider.getUriForFile(
                    MainActivity.this,
                    getPackageName() + ".fileprovider",
                    apkFile
                );
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                emitUpdateProgress("installing", 100, "Membuka installer Android... Ketuk 'Perbarui / Update'.");
                startActivity(installIntent);
            } catch (Exception e) {
                emitUpdateProgress(
                    "error",
                    0,
                    "Gagal membuka installer: " + (e.getMessage() != null ? e.getMessage() : "Error")
                );
            }
        });
    }

    public class PalucagadaBridge {
        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(() -> finish());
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
        public void downloadAndInstallApk(final String rawUrl) {
            if (rawUrl == null || !rawUrl.trim().startsWith("https://")) {
                emitUpdateProgress("error", 0, "Link update tidak valid.");
                return;
            }
            if (!updateInProgress.compareAndSet(false, true)) {
                return;
            }

            final String targetUrl = rawUrl.trim();
            emitUpdateProgress("downloading", 2, "Menghubungkan ke server update...");

            new Thread(() -> {
                HttpURLConnection conn = null;
                try {
                    String currentUrl = targetUrl;
                    int redirects = 0;
                    int statusCode;
                    while (true) {
                        URL url = new URL(currentUrl);
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setInstanceFollowRedirects(false);
                        conn.setConnectTimeout(15000);
                        conn.setReadTimeout(30000);
                        conn.setRequestProperty("User-Agent", "PalucagadaGadget-Android/1.0");
                        statusCode = conn.getResponseCode();

                        if (statusCode == 301 || statusCode == 302 || statusCode == 303
                                || statusCode == 307 || statusCode == 308) {
                            String location = conn.getHeaderField("Location");
                            conn.disconnect();
                            if (location == null || redirects >= 8) {
                                throw new Exception("Terlalu banyak pengalihan URL.");
                            }
                            URL next = new URL(url, location);
                            currentUrl = next.toString();
                            redirects++;
                            continue;
                        }
                        break;
                    }

                    if (statusCode != HttpURLConnection.HTTP_OK) {
                        throw new Exception("Server mengembalikan HTTP " + statusCode);
                    }

                    long totalBytes = conn.getContentLengthLong();
                    File apkFile = new File(getCacheDir(), "palucagada-update.apk");
                    if (apkFile.exists()) apkFile.delete();

                    long downloaded = 0;
                    int lastPercent = -1;
                    try (InputStream in = conn.getInputStream();
                         FileOutputStream out = new FileOutputStream(apkFile)) {
                        byte[] buf = new byte[16384];
                        int len;
                        while ((len = in.read(buf)) != -1) {
                            out.write(buf, 0, len);
                            downloaded += len;
                            if (totalBytes > 0) {
                                int pct = (int) Math.min(99, (downloaded * 100L) / totalBytes);
                                if (pct != lastPercent) {
                                    lastPercent = pct;
                                    emitUpdateProgress("downloading", pct, "Mengunduh pembaruan (" + pct + "%)...");
                                }
                            }
                        }
                        out.flush();
                    }

                    if (downloaded < 100000) {
                        apkFile.delete();
                        throw new Exception("File update tidak lengkap. Coba lagi.");
                    }

                    launchApkInstaller(apkFile);
                } catch (Exception e) {
                    emitUpdateProgress(
                        "error",
                        0,
                        "Gagal mengunduh update: " + (e.getMessage() != null ? e.getMessage() : "Periksa koneksi internet.")
                    );
                } finally {
                    if (conn != null) conn.disconnect();
                    updateInProgress.set(false);
                }
            }).start();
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
