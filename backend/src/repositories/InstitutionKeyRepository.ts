import crypto from 'crypto';
import { getDb } from '../config/database.js';

export interface InstitutionKeyRecord {
  id: string;
  institution_id: string;
  key_id: string;
  algorithm: string;
  public_key_pem: string;
  encrypted_private_key: string;
  signing_cert_pem: string | null;
  encrypted_rsa_private_key: string | null;
  status: 'ACTIVE' | 'ROTATED' | 'REVOKED';
  created_at: string;
}

export interface PublicInstitutionKey {
  keyId: string;
  institutionId: string;
  algorithm: string;
  publicKeyPem: string;
  signingCertPem: string | null;
  status: 'ACTIVE' | 'ROTATED' | 'REVOKED';
  createdAt: string;
}

export class InstitutionKeyRepository {
  static toPublic(record: InstitutionKeyRecord): PublicInstitutionKey {
    return {
      keyId: record.key_id,
      institutionId: record.institution_id,
      algorithm: record.algorithm,
      publicKeyPem: record.public_key_pem,
      signingCertPem: record.signing_cert_pem,
      status: record.status,
      createdAt: record.created_at,
    };
  }

  static async findActiveByInstitution(institutionId: string): Promise<InstitutionKeyRecord | null> {
    const db = await getDb();
    const row = db
      .prepare(
        `SELECT * FROM institution_keys
         WHERE institution_id = ? AND status = 'ACTIVE'
         ORDER BY created_at DESC LIMIT 1`
      )
      .get<InstitutionKeyRecord>(institutionId);
    return row || null;
  }

  static async findByKeyId(keyId: string): Promise<InstitutionKeyRecord | null> {
    const db = await getDb();
    const row = db
      .prepare('SELECT * FROM institution_keys WHERE key_id = ?')
      .get<InstitutionKeyRecord>(keyId);
    return row || null;
  }

  static async create(input: {
    institution_id: string;
    key_id: string;
    algorithm?: string;
    public_key_pem: string;
    encrypted_private_key: string;
    signing_cert_pem?: string | null;
    encrypted_rsa_private_key?: string | null;
  }): Promise<InstitutionKeyRecord> {
    const db = await getDb();
    const id = crypto.randomUUID();
    db.prepare(
      `INSERT INTO institution_keys
        (id, institution_id, key_id, algorithm, public_key_pem, encrypted_private_key, signing_cert_pem, encrypted_rsa_private_key, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`
    ).run(
      id,
      input.institution_id,
      input.key_id,
      input.algorithm || 'ED25519',
      input.public_key_pem,
      input.encrypted_private_key,
      input.signing_cert_pem || null,
      input.encrypted_rsa_private_key || null
    );
    const created = db.prepare('SELECT * FROM institution_keys WHERE id = ?').get<InstitutionKeyRecord>(id);
    return created!;
  }

  static async updateStatus(keyId: string, status: InstitutionKeyRecord['status']): Promise<boolean> {
    const db = await getDb();
    const res = db
      .prepare('UPDATE institution_keys SET status = ? WHERE key_id = ?')
      .run(status, keyId);
    return res.changes > 0;
  }
}
