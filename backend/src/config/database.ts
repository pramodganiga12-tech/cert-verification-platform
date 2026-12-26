import initSqlJs, { Database as SqlJsDatabase } from 'sql.js';
import path from 'path';
import fs from 'fs';

let sqlInstance: SqlJsDatabase | null = null;

export function getDbPath(): string {
  const envPath = process.env.DATABASE_PATH;
  if (envPath) {
    return path.isAbsolute(envPath)
      ? envPath
      : path.resolve(__dirname, '../../../', envPath);
  }
  return path.resolve(__dirname, '../../../database/platform.sqlite');
}

export function saveDb(): void {
  if (sqlInstance) {
    const data = sqlInstance.export();
    const buffer = Buffer.from(data);
    const dbPath = getDbPath();
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(dbPath, buffer);
  }
}

export async function initDatabaseInstance(): Promise<SqlJsDatabase> {
  if (!sqlInstance) {
    const SQL = await initSqlJs();
    const dbPath = getDbPath();
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }

    if (fs.existsSync(dbPath)) {
      const fileBuffer = fs.readFileSync(dbPath);
      sqlInstance = new SQL.Database(fileBuffer);
    } else {
      sqlInstance = new SQL.Database();
    }

    const { runMigrationsAndSeeds } = await import('./seed.js');
    await runMigrationsAndSeeds(sqlInstance);

    // Idempotent Phase 3 migration: ensure template columns exist without losing records
    try {
      const colsResult = sqlInstance.exec('PRAGMA table_info(certificates)');
      if (colsResult.length > 0) {
        const colNames = new Set(colsResult[0].values.map((row) => String(row[1])));
        let migrated = false;
        if (!colNames.has('template_id')) {
          sqlInstance.exec("ALTER TABLE certificates ADD COLUMN template_id TEXT NOT NULL DEFAULT 'traditional_academic'");
          migrated = true;
        }
        if (!colNames.has('template_config')) {
          sqlInstance.exec('ALTER TABLE certificates ADD COLUMN template_config TEXT');
          migrated = true;
        }
        // Idempotent Phase 6 migration: separate PDF hashes, digital signatures, supersession
        const phase6Cols: [string, string][] = [
          ['original_pdf_hash', 'TEXT'],
          ['generated_pdf_hash', 'TEXT'],
          ['signature', 'TEXT'],
          ['attestation_payload', 'TEXT'],
          ['signing_key_id', 'TEXT'],
          ['pades_signed', 'INTEGER NOT NULL DEFAULT 0'],
          ['superseded_by', 'TEXT'],
        ];
        for (const [col, def] of phase6Cols) {
          if (!colNames.has(col)) {
            sqlInstance.exec(`ALTER TABLE certificates ADD COLUMN ${col} ${def}`);
            migrated = true;
          }
        }
        if (migrated) {
          saveDb();
        }
      }

      // Idempotent Phase 4 & Phase 6 tables
      sqlInstance.exec(`
        CREATE TABLE IF NOT EXISTS qr_verification_tokens (
          id TEXT PRIMARY KEY,
          token TEXT NOT NULL UNIQUE,
          certificate_id TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'REVOKED')),
          revocation_reason TEXT,
          revoked_at TEXT,
          expires_at TEXT,
          last_verified_at TEXT,
          scan_count INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (certificate_id) REFERENCES certificates(id) ON DELETE CASCADE
        );
        CREATE UNIQUE INDEX IF NOT EXISTS idx_qr_tokens_token ON qr_verification_tokens(token);
        CREATE INDEX IF NOT EXISTS idx_qr_tokens_cert_id ON qr_verification_tokens(certificate_id);

        CREATE TABLE IF NOT EXISTS institution_keys (
          id TEXT PRIMARY KEY,
          institution_id TEXT NOT NULL,
          key_id TEXT NOT NULL UNIQUE,
          algorithm TEXT NOT NULL DEFAULT 'ED25519',
          public_key_pem TEXT NOT NULL,
          encrypted_private_key TEXT NOT NULL,
          signing_cert_pem TEXT,
          encrypted_rsa_private_key TEXT,
          status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK(status IN ('ACTIVE', 'ROTATED', 'REVOKED')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_institution_keys_inst ON institution_keys(institution_id);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_institution_keys_key_id ON institution_keys(key_id);

        CREATE TABLE IF NOT EXISTS document_registrations (
          id TEXT PRIMARY KEY,
          institution_id TEXT NOT NULL,
          uploaded_by_user_id TEXT,
          original_filename TEXT NOT NULL,
          original_size_bytes INTEGER NOT NULL,
          original_pdf_hash TEXT NOT NULL,
          original_storage_path TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'PENDING_REVIEW' CHECK(status IN ('PENDING_REVIEW', 'REGISTERED', 'REJECTED')),
          extracted_metadata_json TEXT,
          qr_detected INTEGER NOT NULL DEFAULT 0 CHECK(qr_detected IN (0, 1)),
          detected_qr_payload TEXT,
          existing_signature_json TEXT,
          ocr_used INTEGER NOT NULL DEFAULT 0 CHECK(ocr_used IN (0, 1)),
          ocr_status TEXT NOT NULL DEFAULT 'NOT_NEEDED',
          is_duplicate INTEGER NOT NULL DEFAULT 0 CHECK(is_duplicate IN (0, 1)),
          duplicate_of_certificate_id TEXT,
          duplicate_of_registration_id TEXT,
          certificate_id TEXT,
          stamped_copy_hash TEXT,
          stamped_storage_path TEXT,
          reviewer_user_id TEXT,
          reviewed_at TEXT,
          rejection_reason TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE,
          FOREIGN KEY (certificate_id) REFERENCES certificates(id) ON DELETE SET NULL
        );
        CREATE INDEX IF NOT EXISTS idx_doc_reg_inst ON document_registrations(institution_id);
        CREATE INDEX IF NOT EXISTS idx_doc_reg_orig_hash ON document_registrations(original_pdf_hash);
      `);
      saveDb();
    } catch {
      // Table may not exist yet in brand-new empty test databases prior to migration script
    }
  }
  return sqlInstance;
}

export interface StatementWrapper {
  get<T = Record<string, unknown>>(...params: unknown[]): T | undefined;
  all<T = Record<string, unknown>>(...params: unknown[]): T[];
  run(...params: unknown[]): { changes: number };
}

export interface DbWrapper {
  prepare(sql: string): StatementWrapper;
  exec(sql: string): void;
  close(): void;
}

export function getDbWrapper(rawDb: SqlJsDatabase): DbWrapper {
  const sanitizeParams = (params: unknown[]) => params.map((p) => (p === undefined ? null : p));

  return {
    prepare(sql: string): StatementWrapper {
      return {
        get<T = Record<string, unknown>>(...params: unknown[]): T | undefined {
          const stmt = rawDb.prepare(sql);
          try {
            stmt.bind(sanitizeParams(params) as (string | number | null | Uint8Array)[]);
            if (stmt.step()) {
              const row = stmt.getAsObject();
              return row as unknown as T;
            }
            return undefined;
          } finally {
            stmt.free();
          }
        },
        all<T = Record<string, unknown>>(...params: unknown[]): T[] {
          const stmt = rawDb.prepare(sql);
          const results: T[] = [];
          try {
            stmt.bind(sanitizeParams(params) as (string | number | null | Uint8Array)[]);
            while (stmt.step()) {
              results.push(stmt.getAsObject() as unknown as T);
            }
            return results;
          } finally {
            stmt.free();
          }
        },
        run(...params: unknown[]): { changes: number } {
          const clean = sanitizeParams(params) as (string | number | null | Uint8Array)[];
          rawDb.run(sql, clean);
          const changes = rawDb.getRowsModified();
          saveDb();
          return { changes };
        }
      };
    },
    exec(sql: string): void {
      rawDb.exec(sql);
      saveDb();
    },
    close(): void {
      saveDb();
      sqlInstance = null;
    }
  };
}

export async function getDb(): Promise<DbWrapper> {
  const rawDb = await initDatabaseInstance();
  return getDbWrapper(rawDb);
}

export function closeDb(): void {
  if (sqlInstance) {
    saveDb();
    sqlInstance.close();
    sqlInstance = null;
  }
}
