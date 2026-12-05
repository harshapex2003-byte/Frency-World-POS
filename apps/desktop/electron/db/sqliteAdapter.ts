import { DatabaseSync, backup } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export interface SqliteStatement {
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Record<string, unknown>[];
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint };
}

export class LocalDatabase {
  public readonly raw: DatabaseSync;
  public readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    if (filePath !== ':memory:') {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
    }
    this.raw = new DatabaseSync(filePath);
    this.raw.exec('PRAGMA journal_mode = WAL;');
    this.raw.exec('PRAGMA synchronous = FULL;');
    this.raw.exec('PRAGMA foreign_keys = ON;');
    this.raw.exec('PRAGMA busy_timeout = 5000;');
  }

  exec(sql: string): void {
    this.raw.exec(sql);
  }

  prepare(sql: string): SqliteStatement {
    const stmt = this.raw.prepare(sql);
    return {
      get: (...params: unknown[]) => stmt.get(...(params as never[])) as Record<string, unknown> | undefined,
      all: (...params: unknown[]) => stmt.all(...(params as never[])) as Record<string, unknown>[],
      run: (...params: unknown[]) => {
        const res = stmt.run(...(params as never[]));
        return { changes: Number(res.changes), lastInsertRowid: res.lastInsertRowid };
      },
    };
  }

  transaction<T>(fn: () => T): T {
    this.raw.exec('BEGIN IMMEDIATE;');
    try {
      const result = fn();
      this.raw.exec('COMMIT;');
      return result;
    } catch (err) {
      try {
        this.raw.exec('ROLLBACK;');
      } catch {
        // Ignore rollback errors if transaction already closed
      }
      throw err;
    }
  }

  checkIntegrity(): { ok: boolean; message: string } {
    const row = this.prepare('PRAGMA integrity_check;').get();
    const val = row ? String(Object.values(row)[0] ?? '') : 'unknown';
    return { ok: val.toLowerCase() === 'ok', message: val };
  }

  async backupTo(destPath: string): Promise<void> {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    if (fs.existsSync(destPath)) {
      fs.unlinkSync(destPath);
    }
    await backup(this.raw, destPath);
  }

  close(): void {
    this.raw.close();
  }
}
