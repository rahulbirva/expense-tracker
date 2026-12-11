package com.ledgerflow.app;

import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class UpiNotificationListenerService extends NotificationListenerService {

    private static final String TAG = "LedgerFlowListener";
    private static final long DEDUP_WINDOW_MS = 10_000L;
    private static final int CONNECT_TIMEOUT_MS = 60_000;
    private static final int READ_TIMEOUT_MS = 60_000;

    private static final Set<String> ALLOWED_PACKAGES = new HashSet<>(Arrays.asList(
        "com.google.android.apps.messaging",
        "com.android.mms",
        "com.samsung.android.messaging",
        "com.vivo.message",
        "com.google.android.apps.nbu.paisa.user",
        "com.phonepe.app",
        "net.one97.paytm",
        "in.org.npci.upiapp",
        "in.amazon.mShop.android.shopping"
    ));

    private static final String[] FINANCIAL_KEYWORDS = new String[] {
        "debited",
        "credited",
        "sent rs",
        "paid rs",
        "upi ref",
        "upi",
        "a/c",
        "vpa"
    };

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Object dedupLock = new Object();
    private String lastSignature = "";
    private long lastTimestampMs = 0L;

    @Override
    public void onDestroy() {
        super.onDestroy();
        executor.shutdownNow();
    }

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || sbn.isOngoing()) {
            return;
        }

        String source = sbn.getPackageName();
        if (source == null || getPackageName().equals(source)) {
            return;
        }

        Notification notification = sbn.getNotification();
        if (notification == null || notification.extras == null) {
            return;
        }

        Bundle extras = notification.extras;
        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence bigTextCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
        CharSequence textCs = extras.getCharSequence(Notification.EXTRA_TEXT);

        String title = titleCs != null ? titleCs.toString().trim() : "";
        String body = bigTextCs != null && bigTextCs.toString().trim().length() > 0
            ? bigTextCs.toString().trim()
            : (textCs != null ? textCs.toString().trim() : "");

        if (title.isEmpty() && body.isEmpty()) {
            return;
        }

        boolean isKnownPackage = ALLOWED_PACKAGES.contains(source);
        String combinedLower = (title + " " + body).toLowerCase(Locale.ROOT);
        if (!isKnownPackage && !containsFinancialKeyword(combinedLower)) {
            return;
        }

        String signature = title + "|" + body;
        long now = System.currentTimeMillis();
        synchronized (dedupLock) {
            if (signature.equals(lastSignature) && (now - lastTimestampMs) < DEDUP_WINDOW_MS) {
                return;
            }
            lastSignature = signature;
            lastTimestampMs = now;
        }

        SharedPreferences prefs = getSharedPreferences(
            NotificationBridgePlugin.PREFS_NAME,
            Context.MODE_PRIVATE
        );
        String apiUrl = prefs.getString(NotificationBridgePlugin.KEY_API_URL, null);
        String webhookToken = prefs.getString(NotificationBridgePlugin.KEY_WEBHOOK_TOKEN, null);

        if (apiUrl == null || apiUrl.trim().isEmpty() || webhookToken == null || webhookToken.trim().isEmpty()) {
            return;
        }

        final String targetUrl = apiUrl.trim();
        final String token = webhookToken.trim();
        final String payloadTitle = title;
        final String payloadBody = body;
        final String payloadSource = source;

        executor.execute(() -> postNotification(targetUrl, token, payloadTitle, payloadBody, payloadSource));
    }

    private static boolean containsFinancialKeyword(String lowerText) {
        for (String keyword : FINANCIAL_KEYWORDS) {
            if (lowerText.contains(keyword)) {
                return true;
            }
        }
        return false;
    }

    private void postNotification(
        String apiUrl,
        String webhookToken,
        String title,
        String body,
        String source
    ) {
        HttpURLConnection conn = null;
        try {
            JSONObject json = new JSONObject();
            json.put("title", title);
            json.put("body", body);
            json.put("source", source);
            byte[] payloadBytes = json.toString().getBytes(StandardCharsets.UTF_8);

            URL url = new URL(apiUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            conn.setRequestProperty("x-api-key", webhookToken);

            try (OutputStream os = conn.getOutputStream()) {
                os.write(payloadBytes);
            }

            int responseCode = conn.getResponseCode();
            if (responseCode < 200 || responseCode >= 300) {
                Log.w(TAG, "Ingest webhook returned HTTP " + responseCode);
            }
        } catch (Exception ex) {
            Log.e(TAG, "Failed to forward notification to LedgerFlow", ex);
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }
}
