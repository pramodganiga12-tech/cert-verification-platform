import crypto from 'crypto';
import { getDb } from '../config/database.js';

export interface QrTokenRecord {
  id: string;
  token: string;
  certificate_id: string;
  status: 'ACTIVE' | 'REVOKED';
  revocation_reason: string | null;
  revoked_at: string | null;
  expires_at: string | null;
  last_verified_at: string | null;
  scan_count: number;
  created_at: string;
}

export class QrTokenRepository {
  static async create(input: {
    id?: string;
    token: string;
    certificate_id: string;
    expires_at?: string | null;
  }): Promise<QrTokenRecord> {
    const db = await getDb();
    const id = input.id || crypto.randomUUID();
    db.prepare(`
      INSERT INTO qr_verification_tokens (id, token, certificate_id, status, expires_at)
      VALUES (?, ?, ?, 'ACTIVE', ?)
    `).run(id, input.token, input.certificate_id, input.expires_at || null);
    const created = db.prepare('SELECT * FROM qr_verification_tokens WHERE id = ?').get<QrTokenRecord>(id);
    return created!;
  }

  static async findByToken(token: string): Promise<QrTokenRecord | null> {
    const db = await getDb();
    const row = db
      .prepare('SELECT * FROM qr_verification_tokens WHERE token = ?')
      .get<QrTokenRecord>(token.trim());
    return row || null;
  }

  static async findActiveByCertificateId(certificateId: string): Promise<QrTokenRecord | null> {
    const db = await getDb();
    const row = db
      .prepare(
        `SELECT * FROM qr_verification_tokens
         WHERE certificate_id = ? AND status = 'ACTIVE'
         ORDER BY created_at DESC LIMIT 1`
      )
      .get<QrTokenRecord>(certificateId);
    return row || null;
  }

  static async findLatestByCertificateId(certificateId: string): Promise<QrTokenRecord | null> {
    const db = await getDb();
    const row = db
      .prepare(
        `SELECT * FROM qr_verification_tokens
         WHERE certificate_id = ?
         ORDER BY created_at DESC LIMIT 1`
      )
      .get<QrTokenRecord>(certificateId);
    return row || null;
  }

  static async revokeByToken(token: string, reason: string): Promise<boolean> {
    const db = await getDb();
    const res = db
      .prepare(
        `UPDATE qr_verification_tokens
         SET status = 'REVOKED', revocation_reason = ?, revoked_at = datetime('now')
         WHERE token = ? AND status = 'ACTIVE'`
      )
      .run(reason, token.trim());
    return res.changes > 0;
  }

  static async revokeAllForCertificate(certificateId: string, reason: string): Promise<number> {
    const db = await getDb();
    const res = db
      .prepare(
        `UPDATE qr_verification_tokens
         SET status = 'REVOKED', revocation_reason = ?, revoked_at = datetime('now')
         WHERE certificate_id = ? AND status = 'ACTIVE'`
      )
      .run(reason, certificateId);
    return res.changes;
  }

  static async recordScan(token: string): Promise<void> {
    const db = await getDb();
    db.prepare(
      `UPDATE qr_verification_tokens
       SET scan_count = scan_count + 1, last_verified_at = datetime('now')
       WHERE token = ?`
    ).run(token.trim());
  }
}
