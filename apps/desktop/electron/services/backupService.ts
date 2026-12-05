import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import type { StorageStatsSnapshot, UserSummary } from '@frency/shared';
import type { LocalDatabase } from '../db/sqliteAdapter';

function getIsoWeekKey(d: Date): string {
  const date = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

function sumDirectoryBytes(dirPath: string): { bytes: number; count: number } {
  if (!dirPath || !fs.existsSync(dirPath)) return { bytes: 0, count: 0 };
  let bytes = 0;
  let count = 0;
  try {
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      const full = path.join(dirPath, entry.name);
      if (entry.isFile()) {
        bytes += fs.statSync(full).size;
        count += 1;
      } else if (entry.isDirectory()) {
        const sub = sumDirectoryBytes(full);
        bytes += sub.bytes;
        count += sub.count;
      }
    }
  } catch {
    // Ignore inaccessible entries
  }
  return { bytes, count };
}

export class BackupService {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: LocalDatabase,
    private readonly defaultBackupDir: string,
    private readonly onRestoreReload?: () => Promise<void>,
    private readonly mediaDir?: string,
    private readonly documentsDir?: string
  ) {}

  startScheduler(): void {
    setTimeout(() => {
      void this.checkMissedBackup();
    }, 8000);

    this.timer = setInterval(() => {
      void this.checkScheduledBackup();
    }, 15 * 60 * 1000);
  }

  stopScheduler(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  private getBackupConfig() {
    const s = this.db
      .prepare(
        `SELECT backup_folder_path, usb_backup_path, backup_retention_days,
                backup_retention_daily, backup_retention_weekly, backup_retention_monthly,
                storage_warning_threshold_percent
         FROM business_settings WHERE id = 'default'`
      )
      .get();
    return {
      targetDir: String(s?.backup_folder_path || '').trim() || this.defaultBackupDir,
      usbDir: String(s?.usb_backup_path || '').trim(),
      dailyKeep: Math.max(1, Number(s?.backup_retention_daily ?? 7)),
      weeklyKeep: Math.max(1, Number(s?.backup_retention_weekly ?? 4)),
      monthlyKeep: Math.max(1, Number(s?.backup_retention_monthly ?? 3)),
      thresholdPercent: Number(s?.storage_warning_threshold_percent ?? 85),
    };
  }

  async createBackup(
    actorName: string,
    triggerType: 'SCHEDULED' | 'MANUAL' | 'MISSED_CATCHUP' | 'PRE_RESTORE',
    options: { encryptPassphrase?: string; compress?: boolean; skipPrune?: boolean } = {}
  ): Promise<{ id: string; filePath: string; sizeBytes: number; checksum: string; compressed: boolean }> {
    const cfg = this.getBackupConfig();
    const useCompression = options.compress !== false;

    fs.mkdirSync(cfg.targetDir, { recursive: true });
    const id = crypto.randomUUID();
    const stamp = `${new Date().toISOString().replace(/[:.]/g, '-')}-${id.slice(0, 6)}`;
    const rawFile = path.join(cfg.targetDir, `frency-world-${stamp}.db`);
    const now = new Date().toISOString();

    try {
      // WAL-safe SQLite online backup
      await this.db.backupTo(rawFile);

      let payload = fs.readFileSync(rawFile);
      let finalFile = rawFile;

      if (useCompression) {
        payload = zlib.gzipSync(payload, { level: 6 });
        const gzFile = `${rawFile}.gz`;
        fs.writeFileSync(gzFile, payload);
        fs.unlinkSync(rawFile);
        finalFile = gzFile;
      }

      let encryptedFlag = 0;
      if (options.encryptPassphrase) {
        const encFile = `${finalFile}.enc`;
        const iv = crypto.randomBytes(12);
        const key = crypto.scryptSync(options.encryptPassphrase, 'frency-world-backup-salt', 32);
        const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
        const encrypted = Buffer.concat([cipher.update(payload), cipher.final()]);
        const tag = cipher.getAuthTag();
        fs.writeFileSync(encFile, Buffer.concat([iv, tag, encrypted]));
        if (fs.existsSync(finalFile)) fs.unlinkSync(finalFile);
        finalFile = encFile;
        encryptedFlag = 1;
      }

      const finalBuf = fs.readFileSync(finalFile);
      const checksum = crypto.createHash('sha256').update(finalBuf).digest('hex');
      const sizeBytes = finalBuf.length;

      let usbCopyPath: string | null = null;
      if (cfg.usbDir && fs.existsSync(cfg.usbDir)) {
        try {
          const destUsb = path.join(cfg.usbDir, path.basename(finalFile));
          fs.copyFileSync(finalFile, destUsb);
          usbCopyPath = destUsb;
        } catch {
          // Non-fatal if external drive unplugged
        }
      }

      this.db
        .prepare(
          `INSERT INTO backup_records (id, file_path, usb_copy_path, size_bytes, checksum, encrypted, compressed, trigger_type, status, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'SUCCESS', ?, ?)`
        )
        .run(id, finalFile, usbCopyPath, sizeBytes, checksum, encryptedFlag, useCompression ? 1 : 0, triggerType, actorName, now);

      // Cloud stores ONLY compact status metadata (never the full SQLite backup file)
      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'BACKUP_RECORD', ?, 'UPSERT', 1, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          id,
          JSON.stringify({
            id,
            file_path: path.basename(finalFile),
            size_bytes: sizeBytes,
            trigger_type: triggerType,
            status: 'SUCCESS',
            created_by: actorName,
            created_at: now,
          }),
          now
        );

      if (!options.skipPrune) {
        this.pruneOldBackupsGfs(cfg.targetDir, cfg.dailyKeep, cfg.weeklyKeep, cfg.monthlyKeep, finalFile);
      }
      return { id, filePath: finalFile, sizeBytes, checksum, compressed: useCompression };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.db
        .prepare(
          `INSERT INTO backup_records (id, file_path, size_bytes, checksum, encrypted, compressed, trigger_type, status, error_message, created_by, created_at)
           VALUES (?, ?, 0, '', 0, ?, ?, 'FAILED', ?, ?, ?)`
        )
        .run(id, rawFile, useCompression ? 1 : 0, triggerType, msg, actorName, now);
      throw err;
    }
  }

  verifyBackupFile(filePath: string, expectedChecksum?: string): { valid: boolean; reason: string } {
    if (!fs.existsSync(filePath)) return { valid: false, reason: 'Backup file does not exist on disk.' };
    const buf = fs.readFileSync(filePath);
    if (buf.length < 32) return { valid: false, reason: 'Backup file is empty or corrupted.' };
    const actualHash = crypto.createHash('sha256').update(buf).digest('hex');
    if (expectedChecksum && actualHash !== expectedChecksum) {
      return { valid: false, reason: 'SHA-256 checksum mismatch.' };
    }

    if (!filePath.endsWith('.enc')) {
      try {
        const plain = filePath.endsWith('.gz') ? zlib.gunzipSync(buf) : buf;
        const header = plain.subarray(0, 15).toString('utf8');
        if (header !== 'SQLite format 3') {
          return { valid: false, reason: 'Invalid SQLite database header.' };
        }
      } catch {
        return { valid: false, reason: 'Compressed backup archive corrupted.' };
      }
    }
    return { valid: true, reason: 'Verified OK' };
  }

  async restoreFromBackup(actor: UserSummary, backupFilePath: string, passphrase?: string): Promise<void> {
    if (actor.role !== 'SUPER_ADMIN') {
      throw new Error('Only Super Admin can restore backups.');
    }
    const verify = this.verifyBackupFile(backupFilePath);
    if (!verify.valid) {
      throw new Error(`Cannot restore invalid backup: ${verify.reason}`);
    }

    let payload = fs.readFileSync(backupFilePath);
    if (backupFilePath.endsWith('.enc')) {
      if (!passphrase) throw new Error('Passphrase required to decrypt backup.');
      const iv = payload.subarray(0, 12);
      const tag = payload.subarray(12, 28);
      const ciphertext = payload.subarray(28);
      const key = crypto.scryptSync(passphrase, 'frency-world-backup-salt', 32);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      payload = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    }

    if (backupFilePath.includes('.gz')) {
      payload = zlib.gunzipSync(payload);
    }

    if (payload.subarray(0, 15).toString('utf8') !== 'SQLite format 3') {
      throw new Error('Decrypted/decompressed payload is not a valid SQLite database.');
    }

    await this.createBackup(actor.fullName, 'PRE_RESTORE', { skipPrune: true });

    const restoreTmp = `${backupFilePath}.tmp-restore.db`;
    fs.writeFileSync(restoreTmp, payload);

    const dbPath = this.db.filePath;
    this.db.close();
    fs.copyFileSync(restoreTmp, dbPath);
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
    }
    if (fs.existsSync(restoreTmp)) {
      fs.unlinkSync(restoreTmp);
    }

    if (this.onRestoreReload) {
      await this.onRestoreReload();
    }
  }

  listBackups(limit = 50): Record<string, unknown>[] {
    return this.db.prepare('SELECT * FROM backup_records ORDER BY created_at DESC LIMIT ?').all(limit);
  }

  getStorageStats(
    pendingSyncCount = 0,
    lastSyncAt: string | null = null,
    supabaseStats: StorageStatsSnapshot['supabase'] = null
  ): StorageStatsSnapshot {
    const cfg = this.getBackupConfig();
    const dbFile = this.db.filePath;
    const dbSizeBytes = dbFile !== ':memory:' && fs.existsSync(dbFile) ? fs.statSync(dbFile).size : 0;
    const walPath = `${dbFile}-wal`;
    const shmPath = `${dbFile}-shm`;
    const walSizeBytes =
      (dbFile !== ':memory:' && fs.existsSync(walPath) ? fs.statSync(walPath).size : 0) +
      (dbFile !== ':memory:' && fs.existsSync(shmPath) ? fs.statSync(shmPath).size : 0);

    const backupStats = sumDirectoryBytes(cfg.targetDir);
    const mediaStats = this.mediaDir ? sumDirectoryBytes(this.mediaDir) : { bytes: 0, count: 0 };
    const tempStats = this.documentsDir ? sumDirectoryBytes(this.documentsDir) : { bytes: 0, count: 0 };

    let diskTotalBytes = 0;
    let diskFreeBytes = 0;
    let diskUsedPercent = 0;
    try {
      const statTarget = fs.existsSync(cfg.targetDir) ? cfg.targetDir : path.dirname(dbFile !== ':memory:' ? dbFile : process.cwd());
      const fsStat = fs.statfsSync(statTarget);
      diskTotalBytes = fsStat.bsize * fsStat.blocks;
      diskFreeBytes = fsStat.bsize * fsStat.bavail;
      diskUsedPercent = diskTotalBytes > 0 ? Math.round(((diskTotalBytes - diskFreeBytes) / diskTotalBytes) * 100) : 0;
    } catch {
      // Ignore if filesystem stat unsupported
    }

    const lastBak = this.db
      .prepare("SELECT created_at FROM backup_records WHERE status = 'SUCCESS' ORDER BY created_at DESC LIMIT 1")
      .get();

    const highestPct = Math.max(
      diskUsedPercent,
      supabaseStats && supabaseStats.dbQuotaBytes > 0
        ? Math.round((supabaseStats.dbBytes / supabaseStats.dbQuotaBytes) * 100)
        : 0,
      supabaseStats && supabaseStats.storageQuotaBytes > 0
        ? Math.round((supabaseStats.storageBytes / supabaseStats.storageQuotaBytes) * 100)
        : 0
    );

    const localWarningLevel: StorageStatsSnapshot['localWarningLevel'] =
      highestPct >= 95 ? 'CRITICAL_95' : highestPct >= 85 ? 'WARN_85' : highestPct >= 70 ? 'WARN_70' : 'OK';

    return {
      dbSizeBytes,
      walSizeBytes,
      backupFolderSizeBytes: backupStats.bytes,
      backupFileCount: backupStats.count,
      mediaFolderSizeBytes: mediaStats.bytes,
      tempCacheSizeBytes: tempStats.bytes,
      diskTotalBytes,
      diskFreeBytes,
      diskUsedPercent,
      lastBackupAt: lastBak ? String(lastBak.created_at) : null,
      pendingSyncCount,
      lastSyncAt,
      warningThresholdPercent: cfg.thresholdPercent,
      localWarningLevel,
      supabase: supabaseStats,
    };
  }

  /**
   * Authorized Safe Cleanup: removes ONLY expired backups per GFS policy, temp files, old generated cache docs,
   * and SYNCED outbox rows older than 7 days. NEVER deletes sales, customers, payments, credit ledgers,
   * stock movements, or audit logs.
   */
  runSafeCleanup(actor: UserSummary): {
    freedBytes: number;
    removedBackups: number;
    removedTempDocs: number;
    prunedSyncOutboxRows: number;
  } {
    const cfg = this.getBackupConfig();
    const removedBackupsResult = this.pruneOldBackupsGfs(cfg.targetDir, cfg.dailyKeep, cfg.weeklyKeep, cfg.monthlyKeep);

    let freedBytes = removedBackupsResult.freedBytes;
    let removedTempDocs = 0;

    if (this.documentsDir && fs.existsSync(this.documentsDir)) {
      const cutoffMs = Date.now() - 7 * 24 * 60 * 60 * 1000;
      for (const f of fs.readdirSync(this.documentsDir)) {
        const full = path.join(this.documentsDir, f);
        try {
          const st = fs.statSync(full);
          if (st.isFile() && (f.includes('.tmp') || st.mtimeMs < cutoffMs)) {
            freedBytes += st.size;
            fs.unlinkSync(full);
            removedTempDocs += 1;
          }
        } catch {
          // Ignore locked files
        }
      }
    }

    const syncCutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const outboxRes = this.db
      .prepare("DELETE FROM sync_outbox WHERE status = 'SYNCED' AND synced_at IS NOT NULL AND synced_at < ?")
      .run(syncCutoff);

    this.db
      .prepare(
        `INSERT INTO audit_logs (id, user_id, user_name, device_id, action, entity_type, details_json, created_at)
         VALUES (?, ?, ?, 'local', 'SAFE_CLEANUP', 'STORAGE', ?, ?)`
      )
      .run(
        crypto.randomUUID(),
        actor.id,
        actor.fullName,
        JSON.stringify({ freedBytes, removedBackups: removedBackupsResult.removed, removedTempDocs, prunedSyncOutboxRows: outboxRes.changes }),
        new Date().toISOString()
      );

    return {
      freedBytes,
      removedBackups: removedBackupsResult.removed,
      removedTempDocs,
      prunedSyncOutboxRows: outboxRes.changes,
    };
  }

  /**
   * GFS Retention: Always retains at least `dailyKeep` newest snapshots (preserving same-day manual backups),
   * plus the newest snapshot per day (dailyKeep), per ISO week (weeklyKeep), and per month (monthlyKeep).
   */
  pruneOldBackupsGfs(
    dir: string,
    dailyKeep = 7,
    weeklyKeep = 4,
    monthlyKeep = 3,
    protectedFile?: string
  ): { removed: number; kept: number; freedBytes: number } {
    if (!fs.existsSync(dir)) return { removed: 0, kept: 0, freedBytes: 0 };
    try {
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.startsWith('frency-world-') && (f.endsWith('.db') || f.endsWith('.gz') || f.endsWith('.enc')))
        .map((f) => ({ name: f, full: path.join(dir, f), stat: fs.statSync(path.join(dir, f)) }))
        .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs || b.name.localeCompare(a.name));

      const keepSet = new Set<string>();
      const dailyBuckets = new Set<string>();
      const weeklyBuckets = new Set<string>();
      const monthlyBuckets = new Set<string>();

      files.forEach((f, idx) => {
        if (protectedFile && path.resolve(f.full) === path.resolve(protectedFile)) {
          keepSet.add(f.full);
        }
        if (idx < dailyKeep) {
          keepSet.add(f.full);
        }
        const dt = new Date(f.stat.mtimeMs);
        const dayKey = dt.toISOString().slice(0, 10);
        const weekKey = getIsoWeekKey(dt);
        const monthKey = dt.toISOString().slice(0, 7);

        if (dailyBuckets.size < dailyKeep && !dailyBuckets.has(dayKey)) {
          dailyBuckets.add(dayKey);
          keepSet.add(f.full);
        }
        if (weeklyBuckets.size < weeklyKeep && !weeklyBuckets.has(weekKey)) {
          weeklyBuckets.add(weekKey);
          keepSet.add(f.full);
        }
        if (monthlyBuckets.size < monthlyKeep && !monthlyBuckets.has(monthKey)) {
          monthlyBuckets.add(monthKey);
          keepSet.add(f.full);
        }
      });

      let removed = 0;
      let freedBytes = 0;
      for (const f of files) {
        if (!keepSet.has(f.full)) {
          freedBytes += f.stat.size;
          fs.unlinkSync(f.full);
          removed += 1;
        }
      }
      return { removed, kept: keepSet.size, freedBytes };
    } catch {
      return { removed: 0, kept: 0, freedBytes: 0 };
    }
  }

  private async checkMissedBackup(): Promise<void> {
    const settings = this.db.prepare("SELECT auto_backup_enabled FROM business_settings WHERE id = 'default'").get();
    if (!settings || Number(settings.auto_backup_enabled) !== 1) return;

    const latest = this.db.prepare("SELECT created_at FROM backup_records WHERE status = 'SUCCESS' ORDER BY created_at DESC LIMIT 1").get();
    if (!latest) {
      await this.createBackup('System Auto', 'MISSED_CATCHUP').catch(() => undefined);
      return;
    }
    const ageHours = (Date.now() - new Date(String(latest.created_at)).getTime()) / (1000 * 60 * 60);
    if (ageHours >= 24) {
      await this.createBackup('System Auto', 'MISSED_CATCHUP').catch(() => undefined);
    }
  }

  private async checkScheduledBackup(): Promise<void> {
    const settings = this.db.prepare("SELECT auto_backup_enabled, backup_time FROM business_settings WHERE id = 'default'").get();
    if (!settings || Number(settings.auto_backup_enabled) !== 1) return;

    const [hh, mm] = String(settings.backup_time || '21:30').split(':').map(Number);
    const now = new Date();
    if (now.getHours() === hh && now.getMinutes() >= (mm ?? 0) && now.getMinutes() < (mm ?? 0) + 15) {
      const todayPrefix = now.toISOString().slice(0, 10);
      const doneToday = this.db
        .prepare("SELECT id FROM backup_records WHERE status = 'SUCCESS' AND created_at LIKE ? LIMIT 1")
        .get(`${todayPrefix}%`);
      if (!doneToday) {
        await this.createBackup('System Schedule', 'SCHEDULED').catch(() => undefined);
      }
    }
  }
}
