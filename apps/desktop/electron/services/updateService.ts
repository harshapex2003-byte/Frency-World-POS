import { app, BrowserWindow, net } from 'electron';
import { autoUpdater, type UpdateInfo } from 'electron-updater';
import type { LocalDatabase } from '../db/sqliteAdapter';
import type { BackupService } from './backupService';

export interface UpdateState {
  currentVersion: string;
  latestVersion: string | null;
  updateAvailable: boolean;
  downloadStatus: 'IDLE' | 'CHECKING' | 'AVAILABLE' | 'DOWNLOADING' | 'DOWNLOADED' | 'ERROR';
  installStatus: 'UP_TO_DATE' | 'PENDING_INSTALL' | 'INSTALL_ON_EXIT' | 'INSTALLED' | 'FAILED';
  downloadProgressPercent: number;
  bytesPerSecond: number;
  totalBytes: number;
  releaseDate: string | null;
  releaseNotes: string | null;
  lastCheckedAt: string | null;
  lastUpdatedAt: string | null;
  lastError: string | null;
  autoCheckEnabled: boolean;
  autoDownloadEnabled: boolean;
  installAfterClosing: boolean;
  activeOperationBusy: boolean;
  history: Array<{ version: string; status: string; timestamp: string; notes?: string }>;
}

export class UpdateService {
  private timer: NodeJS.Timeout | null = null;
  private isChecking = false;
  private state: UpdateState;
  private onStateChanged?: (state: UpdateState) => void;
  private onTelemetrySync?: (telemetry: Record<string, unknown>) => void;

  constructor(
    private readonly db: LocalDatabase,
    private readonly backupService: BackupService,
    private readonly getMainWindow: () => BrowserWindow | null
  ) {
    const prefs = this.loadPrefs();
    this.state = {
      currentVersion: app.getVersion(),
      latestVersion: prefs.latestVersion,
      updateAvailable: false,
      downloadStatus: 'IDLE',
      installStatus: 'UP_TO_DATE',
      downloadProgressPercent: 0,
      bytesPerSecond: 0,
      totalBytes: 0,
      releaseDate: null,
      releaseNotes: null,
      lastCheckedAt: prefs.lastCheckedAt,
      lastUpdatedAt: prefs.lastUpdatedAt,
      lastError: prefs.lastError,
      autoCheckEnabled: prefs.autoCheckEnabled,
      autoDownloadEnabled: prefs.autoDownloadEnabled,
      installAfterClosing: prefs.installAfterClosing,
      activeOperationBusy: false,
      history: prefs.history,
    };

    autoUpdater.autoDownload = prefs.autoDownloadEnabled;
    autoUpdater.autoInstallOnAppQuit = prefs.installAfterClosing;
    autoUpdater.allowDowngrade = false;
    this.bindEvents();
  }

  setHooks(hooks: {
    onStateChanged?: (state: UpdateState) => void;
    onTelemetrySync?: (telemetry: Record<string, unknown>) => void;
  }): void {
    this.onStateChanged = hooks.onStateChanged;
    this.onTelemetrySync = hooks.onTelemetrySync;
  }

  start(): void {
    if (this.state.autoCheckEnabled) {
      setTimeout(() => void this.checkForUpdates('startup'), 10_000);
    }
    this.timer = setInterval(() => {
      if (this.state.autoCheckEnabled) {
        void this.checkForUpdates('periodic_5m');
      }
    }, 5 * 60 * 1000);
  }

  stop(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  getState(): UpdateState {
    return { ...this.state };
  }

  setActiveOperationBusy(busy: boolean): void {
    this.state.activeOperationBusy = busy;
    this.emitState();
  }

  updatePrefs(patch: {
    autoCheckEnabled?: boolean;
    autoDownloadEnabled?: boolean;
    installAfterClosing?: boolean;
  }): UpdateState {
    if (patch.autoCheckEnabled !== undefined) {
      this.state.autoCheckEnabled = patch.autoCheckEnabled;
      this.saveMeta('upd_auto_check', patch.autoCheckEnabled ? '1' : '0');
    }
    if (patch.autoDownloadEnabled !== undefined) {
      this.state.autoDownloadEnabled = patch.autoDownloadEnabled;
      autoUpdater.autoDownload = patch.autoDownloadEnabled;
      this.saveMeta('upd_auto_download', patch.autoDownloadEnabled ? '1' : '0');
    }
    if (patch.installAfterClosing !== undefined) {
      this.state.installAfterClosing = patch.installAfterClosing;
      autoUpdater.autoInstallOnAppQuit = patch.installAfterClosing;
      if (this.state.downloadStatus === 'DOWNLOADED' && patch.installAfterClosing) {
        this.state.installStatus = 'INSTALL_ON_EXIT';
      }
      this.saveMeta('upd_install_on_exit', patch.installAfterClosing ? '1' : '0');
    }
    this.emitState();
    return this.getState();
  }

  async checkForUpdates(trigger = 'manual'): Promise<UpdateState> {
    if (this.isChecking) return this.getState();
    if (!net.isOnline()) {
      this.state.lastError = 'Offline: update check skipped until internet returns.';
      this.emitState();
      return this.getState();
    }
    if (!app.isPackaged) {
      this.state.lastCheckedAt = new Date().toISOString();
      this.saveMeta('upd_last_checked_at', this.state.lastCheckedAt);
      this.state.lastError =
        trigger === 'manual' ? 'Update feed checks run on packaged Windows installer builds.' : null;
      this.emitState();
      return this.getState();
    }

    this.isChecking = true;
    this.state.downloadStatus = 'CHECKING';
    this.state.lastError = null;
    this.emitState();

    try {
      await autoUpdater.checkForUpdates();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.state.downloadStatus = 'ERROR';
      this.state.lastError = msg;
      this.saveMeta('upd_last_error', msg);
      this.pushHistory(this.state.currentVersion, 'CHECK_FAILED', msg);
    } finally {
      this.isChecking = false;
      this.state.lastCheckedAt = new Date().toISOString();
      this.saveMeta('upd_last_checked_at', this.state.lastCheckedAt);
      this.emitState();
      this.pushTelemetry();
    }

    return this.getState();
  }

  async downloadUpdate(): Promise<UpdateState> {
    if (!app.isPackaged) {
      throw new Error('Download is only available on installed Windows builds.');
    }
    this.state.downloadStatus = 'DOWNLOADING';
    this.state.lastError = null;
    this.emitState();
    await autoUpdater.downloadUpdate();
    return this.getState();
  }

  async installUpdateSafely(): Promise<void> {
    if (this.state.activeOperationBusy) {
      throw new Error(
        'Cannot restart while an active bill, payment, receipt print, or backup is in progress. Complete or save the active bill first.'
      );
    }
    if (this.state.downloadStatus !== 'DOWNLOADED') {
      throw new Error('No verified downloaded update is ready to install.');
    }

    // Mandatory pre-update safety backup before closing SQLite
    await this.backupService.createBackup('Auto-Update Pre-Install', 'PRE_RESTORE');
    const now = new Date().toISOString();
    this.state.installStatus = 'INSTALLED';
    this.state.lastUpdatedAt = now;
    this.saveMeta('upd_last_updated_at', now);
    this.pushHistory(this.state.latestVersion || this.state.currentVersion, 'INSTALLED');
    this.pushTelemetry();

    // Safely close WAL SQLite database before Windows installer replaces executable
    this.db.close();
    autoUpdater.quitAndInstall(false, true);
  }

  private bindEvents(): void {
    autoUpdater.on('update-available', (info: UpdateInfo) => {
      this.state.latestVersion = info.version;
      this.state.updateAvailable = true;
      this.state.downloadStatus = this.state.autoDownloadEnabled ? 'DOWNLOADING' : 'AVAILABLE';
      this.state.releaseDate = info.releaseDate || null;
      this.state.releaseNotes =
        typeof info.releaseNotes === 'string'
          ? info.releaseNotes
          : Array.isArray(info.releaseNotes)
          ? info.releaseNotes.map((r) => r.note).filter(Boolean).join('\n')
          : null;
      this.saveMeta('upd_latest_version', info.version);
      this.emitState();
      this.pushTelemetry();
    });

    autoUpdater.on('update-not-available', (info: UpdateInfo) => {
      this.state.latestVersion = info.version || this.state.currentVersion;
      this.state.updateAvailable = false;
      this.state.downloadStatus = 'IDLE';
      this.state.installStatus = 'UP_TO_DATE';
      this.saveMeta('upd_latest_version', this.state.latestVersion);
      this.emitState();
      this.pushTelemetry();
    });

    autoUpdater.on('download-progress', (prog) => {
      this.state.downloadStatus = 'DOWNLOADING';
      this.state.downloadProgressPercent = Math.round(prog.percent);
      this.state.bytesPerSecond = prog.bytesPerSecond;
      this.state.totalBytes = prog.total;
      this.emitState();
    });

    autoUpdater.on('update-downloaded', (info: UpdateInfo) => {
      this.state.latestVersion = info.version;
      this.state.updateAvailable = true;
      this.state.downloadStatus = 'DOWNLOADED';
      this.state.downloadProgressPercent = 100;
      this.state.installStatus = this.state.installAfterClosing ? 'INSTALL_ON_EXIT' : 'PENDING_INSTALL';
      this.pushHistory(info.version, 'DOWNLOADED');
      this.emitState();
      this.pushTelemetry();
    });

    autoUpdater.on('error', (err) => {
      const msg = err instanceof Error ? err.message : String(err);
      this.state.downloadStatus = 'ERROR';
      this.state.installStatus = 'FAILED';
      this.state.lastError = msg;
      this.saveMeta('upd_last_error', msg);
      this.pushHistory(this.state.latestVersion || this.state.currentVersion, 'ERROR', msg);
      this.emitState();
      this.pushTelemetry();
    });
  }

  private emitState(): void {
    const win = this.getMainWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('update:stateChanged', this.getState());
    }
    this.onStateChanged?.(this.getState());
  }

  private pushTelemetry(): void {
    this.onTelemetrySync?.({
      app_version: this.state.currentVersion,
      latest_version: this.state.latestVersion,
      update_available: this.state.updateAvailable,
      download_status: this.state.downloadStatus,
      install_status: this.state.installStatus,
      last_update_at: this.state.lastUpdatedAt,
      update_error: this.state.lastError,
    });
  }

  private pushHistory(version: string, status: string, notes?: string): void {
    this.state.history = [
      { version, status, timestamp: new Date().toISOString(), notes },
      ...this.state.history.slice(0, 19),
    ];
    this.saveMeta('upd_history', JSON.stringify(this.state.history));
  }

  private loadPrefs() {
    const get = (k: string) => {
      const r = this.db.prepare('SELECT value FROM sync_metadata WHERE key = ?').get(k);
      return r ? String(r.value) : null;
    };
    let history: UpdateState['history'] = [];
    try {
      history = JSON.parse(get('upd_history') || '[]') as UpdateState['history'];
    } catch {
      history = [];
    }
    return {
      latestVersion: get('upd_latest_version'),
      lastCheckedAt: get('upd_last_checked_at'),
      lastUpdatedAt: get('upd_last_updated_at'),
      lastError: get('upd_last_error'),
      autoCheckEnabled: get('upd_auto_check') !== '0',
      autoDownloadEnabled: get('upd_auto_download') === '1',
      installAfterClosing: get('upd_install_on_exit') !== '0',
      history,
    };
  }

  private saveMeta(key: string, value: string): void {
    this.db
      .prepare(
        `INSERT INTO sync_metadata (key, value, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
      )
      .run(key, value, new Date().toISOString());
  }
}
