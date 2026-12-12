import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { App as CapacitorApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  BiometricAuth,
  BiometryType,
  type CheckBiometryResult,
} from '@aparajita/capacitor-biometric-auth';
import { useFinance } from './FinanceContext';

const LOCK_BACKGROUND_TIMEOUT_MS = 30_000;

interface StoredAppLockPrefs {
  app_lock_enabled: boolean;
  app_lock_pin_hash: string | null;
  biometric_enabled: boolean;
}

interface AppLockContextValue {
  isLocked: boolean;
  appLockEnabled: boolean;
  biometricEnabled: boolean;
  biometryAvailable: boolean;
  biometryLabel: string;
  isAuthenticatingBiometric: boolean;
  setupPin: (pin: string) => Promise<void>;
  changePin: (pin: string) => Promise<void>;
  disableAppLock: () => void;
  setBiometricEnabled: (enabled: boolean) => void;
  verifyPin: (pin: string) => Promise<boolean>;
  triggerBiometricUnlock: () => Promise<boolean>;
  forgotPinLogout: () => Promise<void>;
}

const AppLockContext = createContext<AppLockContextValue | null>(null);

function storageKeyForUser(userId: string): string {
  return `ledgerflow:applock:${userId}`;
}

function readStoredPrefs(userId: string): StoredAppLockPrefs {
  try {
    const raw = window.localStorage.getItem(storageKeyForUser(userId));
    if (!raw) {
      return {
        app_lock_enabled: false,
        app_lock_pin_hash: null,
        biometric_enabled: false,
      };
    }
    const parsed = JSON.parse(raw) as Partial<StoredAppLockPrefs>;
    return {
      app_lock_enabled: Boolean(parsed.app_lock_enabled && parsed.app_lock_pin_hash),
      app_lock_pin_hash:
        typeof parsed.app_lock_pin_hash === 'string' && parsed.app_lock_pin_hash
          ? parsed.app_lock_pin_hash
          : null,
      biometric_enabled: Boolean(parsed.biometric_enabled),
    };
  } catch {
    return {
      app_lock_enabled: false,
      app_lock_pin_hash: null,
      biometric_enabled: false,
    };
  }
}

function writeStoredPrefs(userId: string, prefs: StoredAppLockPrefs): void {
  try {
    window.localStorage.setItem(storageKeyForUser(userId), JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

function clearStoredPrefs(userId: string): void {
  try {
    window.localStorage.removeItem(storageKeyForUser(userId));
  } catch {
    // Ignore storage errors
  }
}

async function hashPin(userId: string, pin: string): Promise<string> {
  const input = `lf_pin_v1:${userId}:${pin}`;
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(input);
    const digest = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  // Fallback deterministic hash for non-HTTPS web previews
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const code = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ code, 0x85ebca6b) >>> 0;
  }
  return `fb_${h1.toString(16)}_${h2.toString(16)}`;
}

function describeBiometry(info: CheckBiometryResult | null): {
  available: boolean;
  label: string;
} {
  if (!info || !info.isAvailable) {
    return { available: false, label: 'Biometrics' };
  }
  if (
    info.biometryType === BiometryType.fingerprintAuthentication ||
    info.biometryTypes?.includes(BiometryType.fingerprintAuthentication)
  ) {
    return { available: true, label: 'Fingerprint' };
  }
  if (
    info.biometryType === BiometryType.faceAuthentication ||
    info.biometryType === BiometryType.faceId
  ) {
    return { available: true, label: 'Face Unlock' };
  }
  return { available: true, label: 'Biometrics' };
}

export function AppLockProvider({ children }: { children: React.ReactNode }) {
  const { user, authLoading, logout } = useFinance();

  const [prefs, setPrefs] = useState<StoredAppLockPrefs>({
    app_lock_enabled: false,
    app_lock_pin_hash: null,
    biometric_enabled: false,
  });
  const [isLocked, setIsLocked] = useState(false);
  const [biometryInfo, setBiometryInfo] = useState<CheckBiometryResult | null>(null);
  const [isAuthenticatingBiometric, setIsAuthenticatingBiometric] = useState(false);

  const prevAuthLoadingRef = useRef(true);
  const prevUserIdRef = useRef<string | null>(null);
  const backgroundedAtRef = useRef<number | null>(null);
  const biometricPromptActiveRef = useRef(false);

  // Check hardware biometry availability
  useEffect(() => {
    let active = true;
    const refreshBiometry = async () => {
      try {
        const result = await BiometricAuth.checkBiometry();
        if (active) setBiometryInfo(result);
      } catch {
        if (active) setBiometryInfo(null);
      }
    };

    void refreshBiometry();

    let resumeHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void BiometricAuth.addResumeListener((info) => {
        if (active) setBiometryInfo(info);
      })
        .then((handle) => {
          resumeHandle = handle;
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      void resumeHandle?.remove?.();
    };
  }, []);

  // Load preferences and enforce cold-launch lock for restored sessions
  useEffect(() => {
    if (authLoading) {
      prevAuthLoadingRef.current = true;
      return;
    }

    if (!user) {
      prevAuthLoadingRef.current = false;
      prevUserIdRef.current = null;
      backgroundedAtRef.current = null;
      setPrefs({
        app_lock_enabled: false,
        app_lock_pin_hash: null,
        biometric_enabled: false,
      });
      setIsLocked(false);
      return;
    }

    const loaded = readStoredPrefs(user.id);
    setPrefs(loaded);

    const wasColdRestore =
      prevAuthLoadingRef.current && prevUserIdRef.current === null;
    prevAuthLoadingRef.current = false;
    prevUserIdRef.current = user.id;

    if (wasColdRestore && loaded.app_lock_enabled && loaded.app_lock_pin_hash) {
      setIsLocked(true);
    }
  }, [user, authLoading]);

  // Re-lock when backgrounded for > 30 seconds
  useEffect(() => {
    if (!user || !prefs.app_lock_enabled || !prefs.app_lock_pin_hash) {
      backgroundedAtRef.current = null;
      return;
    }

    const handleEnterBackground = () => {
      if (biometricPromptActiveRef.current) return;
      if (backgroundedAtRef.current === null) {
        backgroundedAtRef.current = Date.now();
      }
    };

    const handleReturnForeground = () => {
      if (biometricPromptActiveRef.current) return;
      const bgAt = backgroundedAtRef.current;
      backgroundedAtRef.current = null;
      if (bgAt !== null && Date.now() - bgAt > LOCK_BACKGROUND_TIMEOUT_MS) {
        setIsLocked(true);
      }
    };

    let appStateHandle: { remove: () => Promise<void> } | null = null;
    if (Capacitor.isNativePlatform()) {
      void CapacitorApp.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          handleReturnForeground();
        } else {
          handleEnterBackground();
        }
      })
        .then((handle) => {
          appStateHandle = handle;
        })
        .catch(() => {});
    }

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        handleEnterBackground();
      } else if (document.visibilityState === 'visible') {
        handleReturnForeground();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      void appStateHandle?.remove?.();
    };
  }, [user, prefs.app_lock_enabled, prefs.app_lock_pin_hash]);

  const { available: biometryAvailable, label: biometryLabel } = useMemo(
    () => describeBiometry(biometryInfo),
    [biometryInfo]
  );

  const setupPin = useCallback(
    async (pin: string) => {
      if (!user || !/^\d{4}$/.test(pin)) {
        throw new Error('PIN must be exactly 4 digits');
      }
      const pinHash = await hashPin(user.id, pin);
      const next: StoredAppLockPrefs = {
        app_lock_enabled: true,
        app_lock_pin_hash: pinHash,
        biometric_enabled: biometryAvailable ? prefs.biometric_enabled : false,
      };
      writeStoredPrefs(user.id, next);
      setPrefs(next);
      setIsLocked(false);
    },
    [user, biometryAvailable, prefs.biometric_enabled]
  );

  const changePin = useCallback(
    async (pin: string) => {
      if (!user || !/^\d{4}$/.test(pin)) {
        throw new Error('PIN must be exactly 4 digits');
      }
      const pinHash = await hashPin(user.id, pin);
      const next: StoredAppLockPrefs = {
        ...prefs,
        app_lock_enabled: true,
        app_lock_pin_hash: pinHash,
      };
      writeStoredPrefs(user.id, next);
      setPrefs(next);
    },
    [user, prefs]
  );

  const disableAppLock = useCallback(() => {
    if (!user) return;
    const next: StoredAppLockPrefs = {
      app_lock_enabled: false,
      app_lock_pin_hash: null,
      biometric_enabled: false,
    };
    writeStoredPrefs(user.id, next);
    setPrefs(next);
    setIsLocked(false);
  }, [user]);

  const setBiometricEnabled = useCallback(
    (enabled: boolean) => {
      if (!user) return;
      const next: StoredAppLockPrefs = {
        ...prefs,
        biometric_enabled: Boolean(enabled && biometryAvailable),
      };
      writeStoredPrefs(user.id, next);
      setPrefs(next);
    },
    [user, prefs, biometryAvailable]
  );

  const verifyPin = useCallback(
    async (pin: string): Promise<boolean> => {
      if (!user || !prefs.app_lock_pin_hash || !/^\d{4}$/.test(pin)) {
        return false;
      }
      const candidate = await hashPin(user.id, pin);
      if (candidate === prefs.app_lock_pin_hash) {
        backgroundedAtRef.current = null;
        setIsLocked(false);
        return true;
      }
      return false;
    },
    [user, prefs.app_lock_pin_hash]
  );

  const triggerBiometricUnlock = useCallback(async (): Promise<boolean> => {
    if (!biometryAvailable || !prefs.biometric_enabled) {
      return false;
    }
    if (biometricPromptActiveRef.current) {
      return false;
    }
    biometricPromptActiveRef.current = true;
    setIsAuthenticatingBiometric(true);
    try {
      await BiometricAuth.authenticate({
        reason: 'Unlock LedgerFlow',
        androidTitle: 'Unlock LedgerFlow',
        androidSubtitle: 'Authenticate to view your finances',
        cancelTitle: 'Use PIN',
        allowDeviceCredential: false,
      });
      backgroundedAtRef.current = null;
      setIsLocked(false);
      return true;
    } catch {
      return false;
    } finally {
      biometricPromptActiveRef.current = false;
      setIsAuthenticatingBiometric(false);
    }
  }, [biometryAvailable, prefs.biometric_enabled]);

  const forgotPinLogout = useCallback(async () => {
    if (user) {
      clearStoredPrefs(user.id);
    }
    backgroundedAtRef.current = null;
    setPrefs({
      app_lock_enabled: false,
      app_lock_pin_hash: null,
      biometric_enabled: false,
    });
    setIsLocked(false);
    await logout();
  }, [user, logout]);

  const value = useMemo<AppLockContextValue>(
    () => ({
      isLocked,
      appLockEnabled: prefs.app_lock_enabled,
      biometricEnabled: prefs.biometric_enabled,
      biometryAvailable,
      biometryLabel,
      isAuthenticatingBiometric,
      setupPin,
      changePin,
      disableAppLock,
      setBiometricEnabled,
      verifyPin,
      triggerBiometricUnlock,
      forgotPinLogout,
    }),
    [
      isLocked,
      prefs.app_lock_enabled,
      prefs.biometric_enabled,
      biometryAvailable,
      biometryLabel,
      isAuthenticatingBiometric,
      setupPin,
      changePin,
      disableAppLock,
      setBiometricEnabled,
      verifyPin,
      triggerBiometricUnlock,
      forgotPinLogout,
    ]
  );

  return (
    <AppLockContext.Provider value={value}>{children}</AppLockContext.Provider>
  );
}

export function useAppLock(): AppLockContextValue {
  const ctx = useContext(AppLockContext);
  if (!ctx) {
    throw new Error('useAppLock must be used within an AppLockProvider');
  }
  return ctx;
}
