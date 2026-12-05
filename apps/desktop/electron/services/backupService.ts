import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { UserSummary } from '@frency/shared';
import type { LocalDatabase } from '../db/sqliteAdapter';

export class BackupService {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly db: LocalDatabase,
    private readonly defaultBackupDir: string,
    private readonly onRestoreReload?: () => Promise<void>
  ) {}

  startScheduler(): void {
    // Check missed daily backup shortly after startup
    setTimeout(() => {
      void this.checkMissedBackup();
    }, 8000);

    // Check every 15 minutes against configured backupTime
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

  async createBackup(
    actorName: string,
    triggerType: 'SCHEDULED' | 'MANUAL' | 'MISSED_CATCHUP' | 'PRE_RESTORE',
    options: { encryptPassphrase?: string } = {}
  ): Promise<{ id: string; filePath: string; sizeBytes: number; checksum: string }> {
    const settings = this.db.prepare("SELECT backup_folder_path, usb_backup_path, backup_retention_days FROM business_settings WHERE id = 'default'").get();
    const targetDir = String(settings?.backup_folder_path || '').trim() || this.defaultBackupDir;
    const usbDir = String(settings?.usb_backup_path || '').trim();
    const retentionDays = Math.max(7, Number(settings?.backup_retention_days || 30));

    fs.mkdirSync(targetDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const rawFile = path.join(targetDir, `frency-world-${stamp}.db`);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    try {
      // WAL-safe SQLite online backup
      await this.db.backupTo(rawFile);

      let finalFile = rawFile;
      let encryptedFlag = 0;

      if (options.encryptPassphrase) {
        const encFile = `${rawFile}.enc`;
        const iv = crypto.randomBytes(12);
        const key = crypto.scryptSync(options.encryptPassphrase, 'frency-world-backup-salt', 32);
        const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
        const plain = fs.readFileSync(rawFile);
        const encrypted = Buffer.concat([cipher.update(plain), cipher.final()]);
        const tag = cipher.getAuthTag();
        fs.writeFileSync(encFile, Buffer.concat([iv, tag, encrypted]));
        fs.unlinkSync(rawFile);
        finalFile = encFile;
        encryptedFlag = 1;
      }

      const buf = fs.readFileSync(finalFile);
      const checksum = crypto.createHash('sha256').update(buf).digest('hex');
      const sizeBytes = buf.length;

      let usbCopyPath: string | null = null;
      if (usbDir && fs.existsSync(usbDir)) {
        try {
          const destUsb = path.join(usbDir, path.basename(finalFile));
          fs.copyFileSync(finalFile, destUsb);
          usbCopyPath = destUsb;
        } catch {
          // Non-fatal if USB drive unplugged
        }
      }

      this.db
        .prepare(
          `INSERT INTO backup_records (id, file_path, usb_copy_path, size_bytes, checksum, encrypted, trigger_type, status, created_by, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'SUCCESS', ?, ?)`
        )
        .run(id, finalFile, usbCopyPath, sizeBytes, checksum, encryptedFlag, triggerType, actorName, now);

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
            file_path: finalFile,
            size_bytes: sizeBytes,
            trigger_type: triggerType,
            status: 'SUCCESS',
            created_by: actorName,
            created_at: now,
          }),
          now
        );

      this.pruneOldBackups(targetDir, retentionDays);
      return { id, filePath: finalFile, sizeBytes, checksum };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.db
        .prepare(
          `INSERT INTO backup_records (id, file_path, size_bytes, checksum, encrypted, trigger_type, status, error_message, created_by, created_at)
           VALUES (?, ?, 0, '', 0, ?, 'FAILED', ?, ?, ?)`
        )
        .run(id, rawFile, triggerType, msg, actorName, now);
      throw err;
    }
  }

  verifyBackupFile(filePath: string, expectedChecksum?: string): { valid: boolean; reason: string } {
    if (!fs.existsSync(filePath)) return { valid: false, reason: 'Backup file does not exist on disk.' };
    const buf = fs.readFileSync(filePath);
    if (buf.length < 100) return { valid: false, reason: 'Backup file is empty or corrupted.' };
    const actualHash = crypto.createHash('sha256').update(buf).digest('hex');
    if (expectedChecksum && actualHash !== expectedChecksum) {
      return { valid: false, reason: 'SHA-256 checksum mismatch.' };
    }
    if (!filePath.endsWith('.enc')) {
      const header = buf.subarray(0, 15).toString('utf8');
      if (header !== 'SQLite format 3') {
        return { valid: false, reason: 'Invalid SQLite database header.' };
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

    // Mandatory pre-restore safety backup
    await this.createBackup(actor.fullName, 'PRE_RESTORE');

    let restoreSource = backupFilePath;
    if (backupFilePath.endsWith('.enc')) {
      if (!passphrase) throw new Error('Passphrase required to decrypt backup.');
      const raw = fs.readFileSync(backupFilePath);
      const iv = raw.subarray(0, 12);
      const tag = raw.subarray(12, 28);
      const ciphertext = raw.subarray(28);
      const key = crypto.scryptSync(passphrase, 'frency-world-backup-salt', 32);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      restoreSource = `${backupFilePath}.tmp-restore.db`;
      fs.writeFileSync(restoreSource, plain);
    }

    const dbPath = this.db.filePath;
    this.db.close();
    fs.copyFileSync(restoreSource, dbPath);
    for (const suffix of ['-wal', '-shm']) {
      if (fs.existsSync(dbPath + suffix)) fs.unlinkSync(dbPath + suffix);
    }
    if (restoreSource !== backupFilePath && fs.existsSync(restoreSource)) {
      fs.unlinkSync(restoreSource);
    }

    if (this.onRestoreReload) {
      await this.onRestoreReload();
    }
  }

  listBackups(limit = 50): Record<string, unknown>[] {
    return this.db.prepare('SELECT * FROM backup_records ORDER BY created_at DESC LIMIT ?').all(limit);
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

  private pruneOldBackups(dir: string, retentionDays: number): void {
    try {
      const files = fs
        .readdirSync(dir)
        .filter((f) => f.startsWith('frency-world-') && (f.endsWith('.db') || f.endsWith('.enc')))
        .map((f) => ({ name: f, full: path.join(dir, f), stat: fs.statSync(path.join(dir, f)) }))
        .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs);

      const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
      files.forEach((f, idx) => {
        // Always keep at least 7 latest recovery points
        if (idx >= 7 && f.stat.mtimeMs < cutoff) {
          fs.unlinkSync(f.full);
        }
      });
    } catch {
      // Ignore cleanup errors
    }
  }
}
