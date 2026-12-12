package com.ledgerflow.app;

import android.app.Notification;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import android.util.Log;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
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

    private static final String TAG = "UpiNotification";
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
        "vpa",
        "₹",
        "inr",
        "rs.",
        "rs ",
        "paid to",
        "received from",
        "received rs",
        "money received",
        "sent you",
        "deposited",
        "transaction"
    };

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Object dedupLock = new Object();
    private String lastSignature = "";
    private long lastTimestampMs = 0L;

    @Override
    public void onListenerConnected() {
        super.onListenerConnected();
        Log.i(TAG, "NotificationListenerService connected");
    }

    @Override
    public void onListenerDisconnected() {
        super.onListenerDisconnected();
        Log.w(TAG, "NotificationListenerService disconnected");
    }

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
            Log.d(TAG, "Notification arrived with empty text from package=" + source + "; ignoring");
            return;
        }

        Log.d(TAG, "Notification arrived: package=" + source + ", titleLength=" + title.length() + ", bodyLength=" + body.length());

        boolean isKnownPackage = ALLOWED_PACKAGES.contains(source);
        String combinedLower = (title + " " + body).toLowerCase(Locale.ROOT);
        boolean matchedKeyword = containsFinancialKeyword(combinedLower);
        if (!isKnownPackage && !matchedKeyword) {
            Log.d(TAG, "Notification failed filter (skipped): package=" + source + ", title=\"" + title + "\"");
            return;
        }
        Log.d(TAG, "Notification passed filter: package=" + source + ", knownPackage=" + isKnownPackage + ", matchedKeyword=" + matchedKeyword);

        String signature = title + "|" + body;
        long now = System.currentTimeMillis();
        synchronized (dedupLock) {
            if (signature.equals(lastSignature) && (now - lastTimestampMs) < DEDUP_WINDOW_MS) {
                Log.d(TAG, "Notification skipped (duplicate within " + DEDUP_WINDOW_MS + "ms): package=" + source);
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

        if (webhookToken == null || webhookToken.trim().isEmpty()) {
            Log.w(TAG, "Missing webhookToken in SharedPreferences (" + NotificationBridgePlugin.PREFS_NAME + "); cannot ingest notification from package=" + source);
            return;
        }
        if (apiUrl == null || apiUrl.trim().isEmpty()) {
            Log.w(TAG, "Missing apiUrl in SharedPreferences (" + NotificationBridgePlugin.PREFS_NAME + "); cannot ingest notification from package=" + source);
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
            String responseBody = readStream(
                responseCode >= 200 && responseCode < 300
                    ? conn.getInputStream()
                    : conn.getErrorStream()
            );
            if (responseCode >= 200 && responseCode < 300) {
                Log.i(TAG, "Ingest HTTP POST completed: HTTP " + responseCode + ", source=" + source + ", response=" + responseBody);
            } else {
                Log.w(TAG, "Ingest HTTP POST failed: HTTP " + responseCode + ", source=" + source + ", response=" + responseBody);
            }
        } catch (Exception ex) {
            Log.e(TAG, "Failed to forward notification to LedgerFlow", ex);
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    private static String readStream(InputStream stream) {
        if (stream == null) {
            return "";
        }
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                sb.append(line);
            }
            return sb.toString();
        } catch (Exception ignored) {
            return "";
        }
    }
}
