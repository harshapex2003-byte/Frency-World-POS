import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { hasPermission, type BusinessSettings, type Language, type Permission } from '@frency/shared';
import type { AuthSessionDto, SyncStatusDto } from '../types/ipc';

export type NavRoute =
  | 'pos'
  | 'admin_dashboard'
  | 'supervisor_dashboard'
  | 'inventory'
  | 'stock_count'
  | 'services'
  | 'sales_history'
  | 'customers_suppliers'
  | 'cash_expenses'
  | 'reports'
  | 'hardware'
  | 'backups'
  | 'users'
  | 'settings';

interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  text: string;
}

interface AppContextValue {
  loading: boolean;
  needsSetup: boolean;
  session: AuthSessionDto | null;
  settings: BusinessSettings | null;
  language: Language;
  setLanguage: (lang: Language) => void;
  activeRoute: NavRoute;
  setActiveRoute: (r: NavRoute) => void;
  isLocked: boolean;
  setIsLocked: (v: boolean) => void;
  isOnline: boolean;
  syncStatus: SyncStatusDto | null;
  syncRevision: number;
  toasts: ToastMessage[];
  notify: (type: ToastMessage['type'], text: string) => void;
  setAuthenticatedSession: (s: AuthSessionDto) => void;
  logout: () => Promise<void>;
  refreshSettings: () => Promise<void>;
  refreshSync: () => Promise<void>;
  can: (perm: Permission) => boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [session, setSession] = useState<AuthSessionDto | null>(null);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [language, setLanguage] = useState<Language>('en');
  const [activeRoute, setActiveRoute] = useState<NavRoute>('pos');
  const [isLocked, setIsLocked] = useState(false);
  const [isOnline, setIsOnline] = useState(navigator.onLine);
  const [syncStatus, setSyncStatus] = useState<SyncStatusDto | null>(null);
  const [syncRevision, setSyncRevision] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshSettings = useCallback(async () => {
    const s = await window.frencyApi.settings.get(session?.token);
    setSettings(s);
    setLanguage(s.defaultLanguage);
  }, [session?.token]);

  const refreshSync = useCallback(async () => {
    if (!session?.token) return;
    try {
      const st = await window.frencyApi.sync.status(session.token);
      setSyncStatus(st);
    } catch {
      // ignore
    }
  }, [session?.token]);

  useEffect(() => {
    const init = async () => {
      try {
        const [setupNeeded, cfg] = await Promise.all([
          window.frencyApi.auth.needsSetup(),
          window.frencyApi.settings.get(),
        ]);
        setNeedsSetup(setupNeeded);
        setSettings(cfg);
        setLanguage(cfg.defaultLanguage);
      } finally {
        setLoading(false);
      }
    };
    void init();

    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    if (!session?.token) return;
    void refreshSync();
    const unsubStatus = window.frencyApi.sync.onStatusChanged((st) => setSyncStatus(st));
    const unsubData = window.frencyApi.sync.onDataUpdated((entities) => {
      setSyncRevision((r) => r + 1);
      if (entities.includes('SETTINGS')) {
        void refreshSettings();
      }
      void refreshSync();
    });
    const t = setInterval(() => {
      void refreshSync();
    }, 15000);
    return () => {
      unsubStatus();
      unsubData();
      clearInterval(t);
    };
  }, [session?.token, refreshSync, refreshSettings]);

  const setAuthenticatedSession = useCallback((s: AuthSessionDto) => {
    setNeedsSetup(false);
    setSession(s);
    setIsLocked(false);
    // Role-based landing page per spec!
    if (s.user.role === 'SUPER_ADMIN') setActiveRoute('admin_dashboard');
    else if (s.user.role === 'SUPERVISOR') setActiveRoute('supervisor_dashboard');
    else setActiveRoute('pos');
  }, []);

  const logout = useCallback(async () => {
    if (session?.token) {
      await window.frencyApi.auth.logout(session.token).catch(() => undefined);
    }
    setSession(null);
    setIsLocked(false);
  }, [session?.token]);

  const can = useCallback(
    (perm: Permission) => {
      if (!session) return false;
      return hasPermission(session.user.role, session.user.permissions, perm);
    },
    [session]
  );

  return (
    <AppContext.Provider
      value={{
        loading,
        needsSetup,
        session,
        settings,
        language,
        setLanguage,
        activeRoute,
        setActiveRoute,
        isLocked,
        setIsLocked,
        isOnline,
        syncStatus,
        syncRevision,
        toasts,
        notify,
        setAuthenticatedSession,
        logout,
        refreshSettings,
        refreshSync,
        can,
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
