import fs from 'fs';
import path from 'path';
import initSqlJs from 'sql.js';
import bcrypt from 'bcryptjs';

async function main() {
  const dbPath = path.resolve(__dirname, '../database/platform.sqlite');
  console.log('Opening database:', dbPath);
  
  const SQL = await initSqlJs();
  const fileBuffer = fs.readFileSync(dbPath);
  const db = new SQL.Database(fileBuffer);

  // 1. Insert Shree Devi Institute if not exists
  const instId = 'inst-shreedevi-001';
  const stmtInst = db.prepare(`
    INSERT OR REPLACE INTO institutions (id, name, code, email, address, wallet_address, status, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', datetime('now'))
  `);
  stmtInst.run([
    instId,
    'Shree Devi Institute of Technology',
    'SDIT-001',
    'registrar@sdit.ac.in',
    'Kenjar, Mangalore, Karnataka 574142',
    '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'
  ]);
  stmtInst.free();

  // 2. Insert issuer@vuniv.edu user with password Admin@123456
  const salt = bcrypt.genSaltSync(10);
  const passwordHash = bcrypt.hashSync('Admin@123456', salt);

  const stmtUser = db.prepare(`
    INSERT OR REPLACE INTO users (id, email, password_hash, full_name, role_id, institution_id, status, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', datetime('now'))
  `);
  stmtUser.run([
    'user-issuer-001',
    'issuer@vuniv.edu',
    passwordHash,
    'Shree Devi Institution Issuer',
    'INSTITUTION',
    instId
  ]);
  stmtUser.free();

  // 3. Count certificates to verify it is 0
  const stmtCert = db.prepare(`SELECT count(*) as count FROM certificates`);
  stmtCert.step();
  const certRow = stmtCert.getAsObject();
  stmtCert.free();
  console.log('Current certificates in DB:', certRow.count);

  const data = db.export();
  fs.writeFileSync(dbPath, Buffer.from(data));
  db.close();
  console.log('Successfully verified & updated issuer@vuniv.edu and certificates count');
}

main().catch(console.error);
