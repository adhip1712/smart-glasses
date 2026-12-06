package com.visionarynexus.app;

import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.Settings;
import android.database.Cursor;
import android.webkit.MimeTypeMap;
import android.widget.Toast;

import androidx.core.content.FileProvider;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Checks the Minin release manifest and offers a user-approved APK update.
 * Android still requires confirmation before installing an APK.
 */
final class MininUpdateManager {
    private static final String MANIFEST_URL = "https://minin-downloads.vercel.app/api/android-update";
    private final Activity activity;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private DownloadManager downloadManager;
    private long activeDownloadId = -1L;
    private File pendingInstall;
    private boolean receiverRegistered;

    private final BroadcastReceiver downloadReceiver = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) {
            if (!DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) return;
            long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1L);
            if (id != activeDownloadId) return;
            handleDownloadComplete(id);
        }
    };

    MininUpdateManager(Activity activity) {
        this.activity = activity;
    }

    void start() {
        downloadManager = (DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
        IntentFilter filter = new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE);
        if (Build.VERSION.SDK_INT >= 33) {
            activity.registerReceiver(downloadReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            activity.registerReceiver(downloadReceiver, filter);
        }
        receiverRegistered = true;
        checkForUpdates();
    }

    void onResume() {
        if (pendingInstall != null && pendingInstall.exists()
                && (Build.VERSION.SDK_INT < 26 || activity.getPackageManager().canRequestPackageInstalls())) {
            installDownloadedApk(pendingInstall);
            pendingInstall = null;
        }
    }

    void close() {
        if (receiverRegistered) {
            try { activity.unregisterReceiver(downloadReceiver); } catch (IllegalArgumentException ignored) {}
            receiverRegistered = false;
        }
        executor.shutdownNow();
    }

    private void checkForUpdates() {
        long lastCheck = activity.getPreferences(Context.MODE_PRIVATE).getLong("minin_update_check", 0L);
        long now = System.currentTimeMillis();
        if (now - lastCheck < 6L * 60L * 60L * 1000L) return;
        activity.getPreferences(Context.MODE_PRIVATE).edit().putLong("minin_update_check", now).apply();

        executor.execute(() -> {
            HttpURLConnection connection = null;
            try {
                connection = (HttpURLConnection) new URL(MANIFEST_URL).openConnection();
                connection.setConnectTimeout(10000);
                connection.setReadTimeout(10000);
                connection.setRequestProperty("Accept", "application/json");
                if (connection.getResponseCode() != HttpURLConnection.HTTP_OK) return;
                StringBuilder body = new StringBuilder();
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(connection.getInputStream()))) {
                    String line;
                    while ((line = reader.readLine()) != null) body.append(line);
                }
                JSONObject manifest = new JSONObject(body.toString());
                if (!activity.getPackageName().equals(manifest.optString("appId"))) return;
                int latestCode = manifest.optInt("versionCode", 0);
                String latestVersion = manifest.optString("version", "new version");
                String apkUrl = manifest.optString("apkUrl", "");
                if (latestCode <= BuildConfig.VERSION_CODE || apkUrl.isEmpty()) return;
                activity.runOnUiThread(() -> showUpdateDialog(latestVersion, apkUrl));
            } catch (Exception ignored) {
                // Updates are optional; a network failure must never block app startup.
            } finally {
                if (connection != null) connection.disconnect();
            }
        });
    }

    private void showUpdateDialog(String version, String apkUrl) {
        if (activity.isFinishing() || activity.isDestroyed()) return;
        new AlertDialog.Builder(activity)
                .setTitle("Minin update available")
                .setMessage("Version " + version + " is available. Download it now? Android will ask you to approve installation.")
                .setNegativeButton("Later", null)
                .setPositiveButton("Download", (dialog, which) -> downloadUpdate(apkUrl, version))
                .show();
    }

    private void downloadUpdate(String apkUrl, String version) {
        try {
            File folder = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (folder == null) throw new IllegalStateException("Download storage unavailable");
            File apk = new File(folder, "minin-update.apk");
            if (apk.exists() && !apk.delete()) throw new IllegalStateException("Could not replace old update file");

            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(apkUrl));
            request.setTitle("Minin " + version);
            request.setDescription("Downloading Minin update");
            request.setMimeType("application/vnd.android.package-archive");
            request.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalFilesDir(activity, Environment.DIRECTORY_DOWNLOADS, "minin-update.apk");
            activeDownloadId = downloadManager.enqueue(request);
            Toast.makeText(activity, "Downloading Minin update", Toast.LENGTH_SHORT).show();
        } catch (Exception error) {
            new AlertDialog.Builder(activity).setTitle("Update download failed")
                    .setMessage("Minin could not start the update download. You can try again later.")
                    .setPositiveButton("OK", null).show();
        }
    }

    private void handleDownloadComplete(long id) {
        DownloadManager.Query query = new DownloadManager.Query().setFilterById(id);
        try (Cursor cursor = downloadManager.query(query)) {
            if (cursor == null || !cursor.moveToFirst()) return;
            int status = cursor.getInt(cursor.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            if (status != DownloadManager.STATUS_SUCCESSFUL) {
                Toast.makeText(activity, "Minin update download did not complete", Toast.LENGTH_LONG).show();
                return;
            }
        } catch (Exception error) {
            return;
        }

        File folder = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        File apk = folder == null ? null : new File(folder, "minin-update.apk");
        if (apk == null || !apk.isFile() || !hasMatchingSigningCertificate(apk)) {
            new AlertDialog.Builder(activity)
                    .setTitle("Update needs a compatible signature")
                    .setMessage("The downloaded APK was not signed with the same key as this installed copy. Android cannot update it in place. Your current Minin app has not been changed. A consistently signed release is required.")
                    .setPositiveButton("OK", null).show();
            return;
        }
        pendingInstall = apk;
        onResume();
    }

    private boolean hasMatchingSigningCertificate(File apkFile) {
        try {
            PackageManager pm = activity.getPackageManager();
            PackageInfo installed;
            PackageInfo candidate;
            if (Build.VERSION.SDK_INT >= 28) {
                installed = pm.getPackageInfo(activity.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
                candidate = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), PackageManager.GET_SIGNING_CERTIFICATES);
            } else {
                installed = pm.getPackageInfo(activity.getPackageName(), PackageManager.GET_SIGNATURES);
                candidate = pm.getPackageArchiveInfo(apkFile.getAbsolutePath(), PackageManager.GET_SIGNATURES);
            }
            if (candidate == null || !activity.getPackageName().equals(candidate.packageName)) return false;
            return signingSet(installed).equals(signingSet(candidate));
        } catch (Exception error) {
            return false;
        }
    }

    private Set<String> signingSet(PackageInfo info) {
        Signature[] signatures;
        if (Build.VERSION.SDK_INT >= 28 && info.signingInfo != null) {
            signatures = info.signingInfo.getApkContentsSigners();
        } else {
            signatures = info.signatures;
        }
        Set<String> result = new HashSet<>();
        if (signatures != null) for (Signature signature : signatures) result.add(signature.toCharsString());
        return result;
    }

    private void installDownloadedApk(File apkFile) {
        try {
            if (Build.VERSION.SDK_INT >= 26 && !activity.getPackageManager().canRequestPackageInstalls()) {
                activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + activity.getPackageName())));
                return;
            }
            Uri uri = FileProvider.getUriForFile(activity,
                    activity.getPackageName() + ".fileprovider", apkFile);
            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(uri, "application/vnd.android.package-archive");
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            activity.startActivity(install);
        } catch (Exception error) {
            new AlertDialog.Builder(activity).setTitle("Could not open installer")
                    .setMessage("Minin downloaded the update, but Android could not open the installer.")
                    .setPositiveButton("OK", null).show();
        }
    }
}