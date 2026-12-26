import crypto from 'crypto';
import { getDb } from '../config/database.js';

export type DocumentRegistrationStatus = 'PENDING_REVIEW' | 'REGISTERED' | 'REJECTED';

export interface DocumentRegistrationRecord {
  id: string;
  institution_id: string;
  uploaded_by_user_id: string | null;
  original_filename: string;
  original_size_bytes: number;
  original_pdf_hash: string;
  original_storage_path: string;
  status: DocumentRegistrationStatus;
  extracted_metadata_json: string | null;
  qr_detected: number;
  detected_qr_payload: string | null;
  existing_signature_json: string | null;
  ocr_used: number;
  ocr_status: string;
  is_duplicate: number;
  duplicate_of_certificate_id: string | null;
  duplicate_of_registration_id: string | null;
  certificate_id: string | null;
  stamped_copy_hash: string | null;
  stamped_storage_path: string | null;
  reviewer_user_id: string | null;
  reviewed_at: string | null;
  rejection_reason: string | null;
  created_at: string;
  updated_at: string;
}

export class DocumentRegistrationRepository {
  static async create(input: {
    id?: string;
    institution_id: string;
    uploaded_by_user_id?: string | null;
    original_filename: string;
    original_size_bytes: number;
    original_pdf_hash: string;
    original_storage_path: string;
    status?: DocumentRegistrationStatus;
    extracted_metadata_json?: string | null;
    qr_detected?: boolean;
    detected_qr_payload?: string | null;
    existing_signature_json?: string | null;
    ocr_used?: boolean;
    ocr_status?: string;
    is_duplicate?: boolean;
    duplicate_of_certificate_id?: string | null;
    duplicate_of_registration_id?: string | null;
  }): Promise<DocumentRegistrationRecord> {
    const db = await getDb();
    const id = input.id || crypto.randomUUID();
    db.prepare(
      `INSERT INTO document_registrations (
        id, institution_id, uploaded_by_user_id, original_filename, original_size_bytes,
        original_pdf_hash, original_storage_path, status, extracted_metadata_json,
        qr_detected, detected_qr_payload, existing_signature_json, ocr_used, ocr_status,
        is_duplicate, duplicate_of_certificate_id, duplicate_of_registration_id
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      id,
      input.institution_id,
      input.uploaded_by_user_id || null,
      input.original_filename,
      input.original_size_bytes,
      input.original_pdf_hash.toLowerCase(),
      input.original_storage_path,
      input.status || 'PENDING_REVIEW',
      input.extracted_metadata_json || null,
      input.qr_detected ? 1 : 0,
      input.detected_qr_payload || null,
      input.existing_signature_json || null,
      input.ocr_used ? 1 : 0,
      input.ocr_status || 'NOT_NEEDED',
      input.is_duplicate ? 1 : 0,
      input.duplicate_of_certificate_id || null,
      input.duplicate_of_registration_id || null
    );
    const created = await this.findById(id);
    return created!;
  }

  static async findById(id: string): Promise<DocumentRegistrationRecord | null> {
    const db = await getDb();
    const row = db
      .prepare('SELECT * FROM document_registrations WHERE id = ?')
      .get<DocumentRegistrationRecord>(id);
    return row || null;
  }

  static async findByOriginalHash(hash: string): Promise<DocumentRegistrationRecord | null> {
    const db = await getDb();
    const row = db
      .prepare(
        `SELECT * FROM document_registrations
         WHERE LOWER(original_pdf_hash) = LOWER(?)
         ORDER BY created_at DESC LIMIT 1`
      )
      .get<DocumentRegistrationRecord>(hash.trim());
    return row || null;
  }

  static async listByInstitution(institutionId: string, limit = 50): Promise<DocumentRegistrationRecord[]> {
    const db = await getDb();
    return db
      .prepare(
        `SELECT * FROM document_registrations
         WHERE institution_id = ?
         ORDER BY created_at DESC LIMIT ?`
      )
      .all<DocumentRegistrationRecord>(institutionId, limit);
  }

  static async listAll(limit = 50): Promise<DocumentRegistrationRecord[]> {
    const db = await getDb();
    return db
      .prepare('SELECT * FROM document_registrations ORDER BY created_at DESC LIMIT ?')
      .all<DocumentRegistrationRecord>(limit);
  }

  static async markRegistered(
    id: string,
    updates: {
      certificate_id: string;
      stamped_copy_hash?: string | null;
      stamped_storage_path?: string | null;
      reviewer_user_id?: string | null;
    }
  ): Promise<DocumentRegistrationRecord> {
    const db = await getDb();
    db.prepare(
      `UPDATE document_registrations
       SET status = 'REGISTERED',
           certificate_id = ?,
           stamped_copy_hash = ?,
           stamped_storage_path = ?,
           reviewer_user_id = ?,
           reviewed_at = datetime('now'),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(
      updates.certificate_id,
      updates.stamped_copy_hash || null,
      updates.stamped_storage_path || null,
      updates.reviewer_user_id || null,
      id
    );
    const updated = await this.findById(id);
    return updated!;
  }

  static async markRejected(id: string, reason: string, reviewerUserId?: string | null): Promise<DocumentRegistrationRecord> {
    const db = await getDb();
    db.prepare(
      `UPDATE document_registrations
       SET status = 'REJECTED',
           rejection_reason = ?,
           reviewer_user_id = ?,
           reviewed_at = datetime('now'),
           updated_at = datetime('now')
       WHERE id = ?`
    ).run(reason, reviewerUserId || null, id);
    const updated = await this.findById(id);
    return updated!;
  }
}
