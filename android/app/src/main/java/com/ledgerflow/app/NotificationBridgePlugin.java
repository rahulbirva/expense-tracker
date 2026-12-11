package com.ledgerflow.app;

import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "NotificationBridge")
public class NotificationBridgePlugin extends Plugin {

    public static final String PREFS_NAME = "LedgerFlowPrefs";
    public static final String KEY_API_URL = "apiUrl";
    public static final String KEY_WEBHOOK_TOKEN = "webhookToken";

    @PluginMethod
    public void saveConfig(PluginCall call) {
        String apiUrl = call.getString("apiUrl");
        String webhookToken = call.getString("webhookToken");

        if (apiUrl == null || apiUrl.trim().isEmpty() || webhookToken == null || webhookToken.trim().isEmpty()) {
            call.reject("Both apiUrl and webhookToken are required");
            return;
        }

        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_API_URL, apiUrl.trim())
            .putString(KEY_WEBHOOK_TOKEN, webhookToken.trim())
            .apply();

        call.resolve();
    }

    @PluginMethod
    public void clearConfig(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .remove(KEY_WEBHOOK_TOKEN)
            .apply();

        call.resolve();
    }

    @PluginMethod
    public void isNotificationAccessEnabled(PluginCall call) {
        String packageName = getContext().getPackageName();
        String flat = Settings.Secure.getString(
            getContext().getContentResolver(),
            "enabled_notification_listeners"
        );
        boolean enabled = flat != null && flat.contains(packageName);

        JSObject result = new JSObject();
        result.put("enabled", enabled);
        call.resolve(result);
    }

    @PluginMethod
    public void openNotificationAccessSettings(PluginCall call) {
        Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(intent);
        call.resolve();
    }
}
