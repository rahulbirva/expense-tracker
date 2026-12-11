import { Capacitor, registerPlugin } from '@capacitor/core';
import { buildApiUrl } from './apiService';

export interface NotificationBridgePlugin {
  saveConfig(options: { apiUrl: string; webhookToken: string }): Promise<void>;
  clearConfig(): Promise<void>;
  isNotificationAccessEnabled(): Promise<{ enabled: boolean }>;
  openNotificationAccessSettings(): Promise<void>;
}

const NotificationBridge = registerPlugin<NotificationBridgePlugin>(
  'NotificationBridge'
);

export function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export async function syncNativeNotificationConfig(
  webhookToken: string
): Promise<void> {
  if (!isNativeApp() || !webhookToken.trim()) return;
  try {
    const apiUrl = buildApiUrl('/api/expenses/ingest');
    await NotificationBridge.saveConfig({
      apiUrl,
      webhookToken: webhookToken.trim(),
    });
  } catch (err) {
    console.error('[nativeBridge] Failed to save native config:', err);
  }
}

export async function clearNativeNotificationConfig(): Promise<void> {
  if (!isNativeApp()) return;
  try {
    await NotificationBridge.clearConfig();
  } catch {
    // Ignore native cleanup failure on logout
  }
}

export async function getNativeNotificationAccessEnabled(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const res = await NotificationBridge.isNotificationAccessEnabled();
    return Boolean(res?.enabled);
  } catch {
    return false;
  }
}

export async function openNativeNotificationAccessSettings(): Promise<void> {
  if (!isNativeApp()) return;
  await NotificationBridge.openNotificationAccessSettings();
}
