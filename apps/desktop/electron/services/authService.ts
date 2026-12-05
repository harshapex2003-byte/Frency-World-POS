import crypto from 'node:crypto';
import {
  DEFAULT_ROLE_PERMISSIONS,
  hasPermission,
  type Permission,
  type Role,
  type UserSummary,
} from '@frency/shared';
import type { LocalDatabase } from '../db/sqliteAdapter';

export interface AuthSession {
  token: string;
  user: UserSummary;
  loggedInAt: string;
}

export function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifySecret(secret: string, storedHash: string | null | undefined): boolean {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(secret, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

export class AuthService {
  private sessions = new Map<string, AuthSession>();

  constructor(private readonly db: LocalDatabase) {}

  hasAnyAdmin(): boolean {
    const row = this.db
      .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'SUPER_ADMIN' AND is_active = 1")
      .get();
    return Number(row?.cnt ?? 0) > 0;
  }

  completeSetupWizard(input: {
    fullName: string;
    username: string;
    password: string;
    pin: string;
    businessName: string;
    address: string;
    phone: string;
    whatsapp: string;
    counterNumber: string;
  }): AuthSession {
    if (this.hasAnyAdmin()) {
      throw new Error('Initial setup already completed.');
    }
    const now = new Date().toISOString();
    const userId = crypto.randomUUID();
    const permissions = DEFAULT_ROLE_PERMISSIONS.SUPER_ADMIN;

    this.db.transaction(() => {
      this.db
        .prepare(
          `UPDATE business_settings SET
            business_name = ?, address = ?, phone = ?, whatsapp = ?, counter_number = ?, updated_at = ?
           WHERE id = 'default'`
        )
        .run(input.businessName, input.address, input.phone, input.whatsapp, input.counterNumber, now);

      this.db
        .prepare(
          `INSERT INTO users (id, username, full_name, role, password_hash, pin_hash, permissions_json, is_active, last_login_at, created_at, updated_at)
           VALUES (?, ?, ?, 'SUPER_ADMIN', ?, ?, ?, 1, ?, ?, ?)`
        )
        .run(
          userId,
          input.username.toLowerCase(),
          input.fullName,
          hashSecret(input.password),
          hashSecret(input.pin),
          JSON.stringify(permissions),
          now,
          now,
          now
        );

      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'STAFF_ACCOUNT', ?, 'UPSERT', 1, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          userId,
          JSON.stringify({
            id: userId,
            username: input.username.toLowerCase(),
            full_name: input.fullName,
            role: 'SUPER_ADMIN',
            permissions_json: permissions,
            is_active: true,
            last_login_at: now,
            updated_at: now,
          }),
          now
        );
    });

    return this.createSession({
      id: userId,
      username: input.username.toLowerCase(),
      fullName: input.fullName,
      role: 'SUPER_ADMIN',
      permissions,
      isActive: true,
      hasPin: true,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
    });
  }

  login(input: { username: string; password?: string; pin?: string }, deviceId: string): AuthSession {
    const row = this.db
      .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?)')
      .get(input.username.trim());

    const now = new Date().toISOString();
    if (!row || Number(row.is_active) !== 1) {
      this.recordLoginHistory(null, input.username, null, deviceId, false, 'Account not found or disabled', now);
      throw new Error('Invalid credentials or account disabled.');
    }

    const passwordOk = input.password ? verifySecret(input.password, String(row.password_hash)) : false;
    const pinOk = input.pin ? verifySecret(input.pin, row.pin_hash ? String(row.pin_hash) : null) : false;

    if (!passwordOk && !pinOk) {
      this.recordLoginHistory(String(row.id), String(row.username), String(row.role), deviceId, false, 'Wrong password/PIN', now);
      throw new Error('Invalid username, password, or PIN.');
    }

    this.db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.id);
    this.recordLoginHistory(String(row.id), String(row.username), String(row.role), deviceId, true, 'Success', now);

    return this.createSession(this.mapUserRow(row, now));
  }

  loginByPin(pin: string, deviceId: string): AuthSession {
    const rows = this.db.prepare('SELECT * FROM users WHERE is_active = 1 AND pin_hash IS NOT NULL').all();
    const now = new Date().toISOString();
    for (const row of rows) {
      if (verifySecret(pin, String(row.pin_hash))) {
        this.db.prepare('UPDATE users SET last_login_at = ?, updated_at = ? WHERE id = ?').run(now, now, row.id);
        this.recordLoginHistory(String(row.id), String(row.username), String(row.role), deviceId, true, 'PIN login', now);
        return this.createSession(this.mapUserRow(row, now));
      }
    }
    this.recordLoginHistory(null, 'PIN', null, deviceId, false, 'Invalid PIN', now);
    throw new Error('Invalid PIN.');
  }

  verifyApproverPin(pin: string, requiredPermission: Permission): UserSummary {
    const rows = this.db
      .prepare("SELECT * FROM users WHERE is_active = 1 AND role IN ('SUPER_ADMIN', 'SUPERVISOR') AND pin_hash IS NOT NULL")
      .all();
    for (const row of rows) {
      if (verifySecret(pin, String(row.pin_hash))) {
        const user = this.mapUserRow(row);
        if (hasPermission(user.role, user.permissions, requiredPermission)) {
          return user;
        }
      }
    }
    throw new Error('Invalid Supervisor/Admin approval PIN or insufficient permissions.');
  }

  getSession(token: string | undefined | null): AuthSession {
    if (!token) throw new Error('Unauthorized: missing session.');
    const session = this.sessions.get(token);
    if (!session) throw new Error('Session expired or invalid. Please log in again.');
    // Refresh user status & permissions from DB so remote/admin changes apply immediately
    const row = this.db.prepare('SELECT * FROM users WHERE id = ?').get(session.user.id);
    if (!row || Number(row.is_active) !== 1) {
      this.sessions.delete(token);
      throw new Error('Account has been disabled.');
    }
    session.user = this.mapUserRow(row);
    return session;
  }

  requirePermission(token: string | undefined | null, perm: Permission): AuthSession {
    const session = this.getSession(token);
    if (!hasPermission(session.user.role, session.user.permissions, perm)) {
      throw new Error(`Forbidden: missing permission '${perm}'.`);
    }
    return session;
  }

  logout(token: string): void {
    this.sessions.delete(token);
  }

  listUsers(): UserSummary[] {
    const rows = this.db.prepare('SELECT * FROM users ORDER BY created_at ASC').all();
    return rows.map((r) => this.mapUserRow(r));
  }

  upsertUser(
    actor: UserSummary,
    input: {
      id?: string;
      username: string;
      fullName: string;
      role: Role;
      password?: string;
      pin?: string;
      permissions: Permission[];
      isActive: boolean;
    }
  ): UserSummary {
    const now = new Date().toISOString();
    const id = input.id || crypto.randomUUID();
    const existing = input.id ? this.db.prepare('SELECT * FROM users WHERE id = ?').get(input.id) : undefined;

    if (!existing && !input.password) {
      throw new Error('Password is required when creating a new staff account.');
    }

    this.db.transaction(() => {
      if (existing) {
        const passHash = input.password ? hashSecret(input.password) : String(existing.password_hash);
        const pinHash = input.pin ? hashSecret(input.pin) : (existing.pin_hash ? String(existing.pin_hash) : null);
        this.db
          .prepare(
            `UPDATE users SET username = ?, full_name = ?, role = ?, password_hash = ?, pin_hash = ?, permissions_json = ?, is_active = ?, version = COALESCE(version, 1) + 1, updated_at = ?
             WHERE id = ?`
          )
          .run(
            input.username.toLowerCase(),
            input.fullName,
            input.role,
            passHash,
            pinHash,
            JSON.stringify(input.permissions),
            input.isActive ? 1 : 0,
            now,
            id
          );
      } else {
        this.db
          .prepare(
            `INSERT INTO users (id, username, full_name, role, password_hash, pin_hash, permissions_json, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .run(
            id,
            input.username.toLowerCase(),
            input.fullName,
            input.role,
            hashSecret(input.password!),
            input.pin ? hashSecret(input.pin) : null,
            JSON.stringify(input.permissions),
            input.isActive ? 1 : 0,
            now,
            now
          );
      }

      const uRow = this.db.prepare('SELECT version FROM users WHERE id = ?').get(id);
      const uVer = Number(uRow?.version || 1);
      this.db
        .prepare(
          `INSERT INTO sync_outbox (id, entity_type, entity_id, operation, version, payload_json, status, created_at)
           VALUES (?, 'STAFF_ACCOUNT', ?, 'UPSERT', ?, ?, 'PENDING', ?)`
        )
        .run(
          crypto.randomUUID(),
          id,
          uVer,
          JSON.stringify({
            id,
            username: input.username.toLowerCase(),
            full_name: input.fullName,
            role: input.role,
            permissions_json: input.permissions,
            is_active: input.isActive,
            version: uVer,
            updated_at: now,
          }),
          now
        );

      this.db
        .prepare(
          `INSERT INTO audit_logs (id, user_id, user_name, device_id, action, entity_type, entity_id, details_json, created_at)
           VALUES (?, ?, ?, 'local', ?, 'USER', ?, ?, ?)`
        )
        .run(
          crypto.randomUUID(),
          actor.id,
          actor.fullName,
          existing ? 'UPDATE_USER' : 'CREATE_USER',
          id,
          JSON.stringify({ username: input.username, role: input.role, isActive: input.isActive }),
          now
        );
    });

    const saved = this.db.prepare('SELECT * FROM users WHERE id = ?').get(id)!;
    return this.mapUserRow(saved);
  }

  listLoginHistory(limit = 100): Record<string, unknown>[] {
    return this.db.prepare('SELECT * FROM login_history ORDER BY created_at DESC LIMIT ?').all(limit);
  }

  private createSession(user: UserSummary): AuthSession {
    const token = crypto.randomBytes(32).toString('hex');
    const session: AuthSession = { token, user, loggedInAt: new Date().toISOString() };
    this.sessions.set(token, session);
    return session;
  }

  private recordLoginHistory(
    userId: string | null,
    username: string,
    role: string | null,
    deviceId: string,
    success: boolean,
    reason: string,
    createdAt: string
  ): void {
    this.db
      .prepare(
        `INSERT INTO login_history (id, user_id, username, role, device_id, success, reason, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(crypto.randomUUID(), userId, username, role, deviceId, success ? 1 : 0, reason, createdAt);
  }

  private mapUserRow(row: Record<string, unknown>, overrideLastLogin?: string): UserSummary {
    let perms: Permission[] = [];
    try {
      perms = JSON.parse(String(row.permissions_json || '[]')) as Permission[];
    } catch {
      perms = [];
    }
    return {
      id: String(row.id),
      username: String(row.username),
      fullName: String(row.full_name),
      role: String(row.role) as Role,
      permissions: perms,
      isActive: Number(row.is_active) === 1,
      hasPin: Boolean(row.pin_hash),
      lastLoginAt: overrideLastLogin ?? (row.last_login_at ? String(row.last_login_at) : null),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
  }
}
