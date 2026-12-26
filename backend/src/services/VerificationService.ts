import crypto from 'crypto';
import { CertificateRepository, CertificateRecord } from '../repositories/CertificateRepository.js';
import { InstitutionRepository } from '../repositories/InstitutionRepository.js';
import { InstitutionKeyRepository } from '../repositories/InstitutionKeyRepository.js';
import { StudentRepository } from '../repositories/StudentRepository.js';
import { VerificationLogRepository } from '../repositories/VerificationLogRepository.js';
import { QrTokenRepository } from '../repositories/QrTokenRepository.js';
import { IpfsService } from './ipfs.service.js';
import { BlockchainService } from './BlockchainService.js';
import { CertificateHashService } from './certificateHash.service.js';
import { QrTokenService } from './qrToken.service.js';
import { CryptoSignatureService } from './cryptoSignature.service.js';
import { canonicalizeJSON } from '../utils/canonicalize.js';
import { PdfParserService } from './pdfParser.service.js';
import { PDFDocument } from 'pdf-lib';
import { Logger } from '../utils/logger.js';

export type FinalVerificationStatus = 'VALID' | 'INVALID_HASH' | 'REVOKED' | 'EXPIRED' | 'NOT_FOUND' | 'SUSPICIOUS';

export interface VerificationStep {
  stepName: string;
  status: 'PASSED' | 'FAILED' | 'SKIPPED' | 'WARNING';
  description: string;
  timestamp: string;
}

export interface VerificationReport {
  verificationId: string;
  finalStatus: FinalVerificationStatus;
  isAuthentic: boolean;
  certificateId: string | null;
  certificateNumber: string | null;
  canonicalHash: string | null;
  ipfsCid: string | null;
  onChainTxHash: string | null;
  qrToken?: string | null;
  verificationUrl?: string | null;
  pdfIntegrityMatch?: boolean | null;
  signatureValid?: boolean | null;
  padesValid?: boolean | null;
  issuerDetails: {
    institutionName?: string;
    institutionCode?: string;
    issuerAddress?: string;
  } | null;
  studentDetails: {
    studentName?: string;
    studentId?: string;
  } | null;
  revocationDetails: {
    isRevoked: boolean;
    reason?: string;
    revokedAt?: string;
  } | null;
  explanation: string;
  steps: VerificationStep[];
  verifiedAt: string;
}

export interface RequestContext {
  ipAddress?: string;
  userAgent?: string;
  verifiedByUserId?: string;
}

export class VerificationService {
  private ipfsService: IpfsService;
  private blockchainService: BlockchainService;

  constructor() {
    this.ipfsService = new IpfsService();
    this.blockchainService = BlockchainService.getInstance();
  }

  /**
   * Helper to compute canonical SHA-256 hash for any payload (raw or canonical metadata)
   */
  private computeHashOfAnyPayload(payload: any): string {
    if (!payload || typeof payload !== 'object') return '';
    try {
      if (payload.institutionId && payload.studentId && payload.programName) {
        return CertificateHashService.computeCanonicalHash(payload).canonicalHash;
      }
      const jsonStr = canonicalizeJSON(payload);
      return crypto.createHash('sha256').update(jsonStr, 'utf8').digest('hex');
    } catch {
      return '';
    }
  }

  /**
   * Main verification entrypoint by Canonical SHA-256 Hash
   */
  public async verifyByHash(hash: string, context?: RequestContext): Promise<VerificationReport> {
    const cleanHash = hash.trim().toLowerCase();
    const cert = await CertificateRepository.findByCanonicalHash(cleanHash);
    return this.runVerificationPipeline({ canonicalHash: cleanHash, dbCert: cert }, 'CERTIFICATE_ID', context);
  }

  /**
   * Main verification entrypoint by Certificate ID or Certificate Number
   */
  public async verifyByCertificateId(idOrNumber: string, context?: RequestContext): Promise<VerificationReport> {
    const query = idOrNumber.trim();
    let cert = await CertificateRepository.findById(query);
    if (!cert) {
      cert = await CertificateRepository.findByNumber(query);
    }
    return this.runVerificationPipeline({ searchIdentifier: query, dbCert: cert }, 'CERTIFICATE_ID', context);
  }

  /**
   * Main verification entrypoint by JSON payload structure
   */
  public async verifyByJSON(payload: any, context?: RequestContext): Promise<VerificationReport> {
    const canonicalHash = this.computeHashOfAnyPayload(payload);
    const certNumber = payload?.certificateNumber || payload?.id;

    let cert: CertificateRecord | null = null;
    if (canonicalHash) {
      cert = await CertificateRepository.findByCanonicalHash(canonicalHash);
    }
    if (!cert && certNumber) {
      cert = await CertificateRepository.findByNumber(certNumber);
    }

    return this.runVerificationPipeline({ rawPayload: payload, canonicalHash, dbCert: cert }, 'FILE_UPLOAD', context);
  }

  /**
   * Primary verification entrypoint by cryptographically random opaque QR token.
   */
  public async verifyByToken(token: string, context?: RequestContext): Promise<VerificationReport> {
    const verificationId = crypto.randomUUID();
    const cleanToken = (token || '').trim();
    const steps: VerificationStep[] = [];

    if (!QrTokenService.isValidTokenFormat(cleanToken)) {
      steps.push({
        stepName: '0. QR_TOKEN_VALIDATION',
        status: 'FAILED',
        description: 'Malformed or invalid verification token format.',
        timestamp: new Date().toISOString(),
      });
      return this.finalizeReport(
        verificationId,
        'NOT_FOUND',
        false,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        'Invalid QR verification token format. The token could not be recognized.',
        steps,
        'QR_CODE',
        context
      );
    }

    const tokenRecord = await QrTokenRepository.findByToken(cleanToken);
    if (!tokenRecord) {
      steps.push({
        stepName: '0. QR_TOKEN_LOOKUP',
        status: 'FAILED',
        description: 'Verification token is not registered in the platform database.',
        timestamp: new Date().toISOString(),
      });
      return this.finalizeReport(
        verificationId,
        'NOT_FOUND',
        false,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        'No certificate is associated with this QR verification token.',
        steps,
        'QR_CODE',
        context
      );
    }

    await QrTokenRepository.recordScan(cleanToken);
    const cert = await CertificateRepository.findById(tokenRecord.certificate_id);

    if (tokenRecord.status === 'REVOKED') {
      steps.push({
        stepName: '0. QR_TOKEN_STATUS',
        status: 'FAILED',
        description: `QR verification token was revoked. Reason: "${tokenRecord.revocation_reason || 'Administrative revocation'}".`,
        timestamp: new Date().toISOString(),
      });
      return this.finalizeReport(
        verificationId,
        'REVOKED',
        false,
        cert?.id || tokenRecord.certificate_id,
        cert?.certificate_number || null,
        cert?.canonical_hash || null,
        cert?.ipfs_cid || null,
        null,
        null,
        null,
        `This QR verification token has been REVOKED. Reason: "${tokenRecord.revocation_reason || 'Administrative revocation'}".`,
        steps,
        'QR_CODE',
        context,
        {
          isRevoked: true,
          reason: tokenRecord.revocation_reason || 'QR token revoked',
          revokedAt: tokenRecord.revoked_at || undefined,
        },
        cleanToken,
        QrTokenService.buildVerificationUrl(cleanToken)
      );
    }

    if (tokenRecord.expires_at && new Date(tokenRecord.expires_at).getTime() < Date.now()) {
      steps.push({
        stepName: '0. QR_TOKEN_EXPIRY',
        status: 'FAILED',
        description: `QR verification token expired on ${tokenRecord.expires_at}.`,
        timestamp: new Date().toISOString(),
      });
      return this.finalizeReport(
        verificationId,
        'EXPIRED',
        false,
        cert?.id || tokenRecord.certificate_id,
        cert?.certificate_number || null,
        cert?.canonical_hash || null,
        cert?.ipfs_cid || null,
        null,
        null,
        null,
        `This QR verification token expired on ${tokenRecord.expires_at}.`,
        steps,
        'QR_CODE',
        context,
        null,
        cleanToken,
        QrTokenService.buildVerificationUrl(cleanToken)
      );
    }

    return this.runVerificationPipeline(
      {
        searchIdentifier: cleanToken,
        canonicalHash: cert?.canonical_hash,
        dbCert: cert,
        qrToken: cleanToken,
        verificationUrl: QrTokenService.buildVerificationUrl(cleanToken),
      },
      'QR_CODE',
      context
    );
  }

  /**
   * Main verification entrypoint by QR Code content (URL with domain validation, token, hash, ID, or JSON)
   */
  public async verifyByQR(qrContent: string, context?: RequestContext): Promise<VerificationReport> {
    const parsed = QrTokenService.parseQrPayload(qrContent);

    if (parsed.kind === 'UNTRUSTED_DOMAIN') {
      const verificationId = crypto.randomUUID();
      const steps: VerificationStep[] = [
        {
          stepName: '0. QR_DOMAIN_VALIDATION',
          status: 'FAILED',
          description: `Rejected untrusted QR verification origin: ${parsed.origin}`,
          timestamp: new Date().toISOString(),
        },
      ];
      return this.finalizeReport(
        verificationId,
        'SUSPICIOUS',
        false,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        `SECURITY WARNING: QR code points to an untrusted domain (${parsed.origin}) instead of an authorized CertTrust verification origin.`,
        steps,
        'QR_CODE',
        context
      );
    }

    if (parsed.kind === 'INVALID') {
      const verificationId = crypto.randomUUID();
      const steps: VerificationStep[] = [
        {
          stepName: '0. QR_PAYLOAD_VALIDATION',
          status: 'FAILED',
          description: parsed.reason,
          timestamp: new Date().toISOString(),
        },
      ];
      return this.finalizeReport(
        verificationId,
        'NOT_FOUND',
        false,
        null,
        null,
        null,
        null,
        null,
        null,
        null,
        parsed.reason,
        steps,
        'QR_CODE',
        context
      );
    }

    if (parsed.kind === 'TOKEN') {
      return this.verifyByToken(parsed.token, context);
    }
    if (parsed.kind === 'HASH') {
      return this.verifyByHash(parsed.hash, context);
    }
    if (parsed.kind === 'JSON') {
      return this.verifyByJSON(parsed.data, context);
    }
    return this.verifyByCertificateId(parsed.certificateNumber, context);
  }

  /**
   * Main verification entrypoint by PDF file buffer.
   * A readable QR code alone NEVER proves PDF authenticity — PDF bytes must match registered pdf_hash.
   */
  public async verifyByPDFBuffer(buffer: Buffer, context?: RequestContext): Promise<VerificationReport> {
    const fileHash = crypto.createHash('sha256').update(buffer).digest('hex').toLowerCase();

    // 1. Exact byte-level match against registered PDF hash
    let cert = await CertificateRepository.findByPdfHash(fileHash);
    let exactPdfByteMatch = Boolean(cert);
    let matchedViaQrToken: string | null = null;

    if (!cert) {
      // 2. Attempt to decode embedded QR code from rendered PDF page
      const decodedQr = await QrTokenService.decodeQrFromPdfBuffer(buffer);
      if (decodedQr) {
        const parsedQr = QrTokenService.parseQrPayload(decodedQr);
        if (parsedQr.kind === 'UNTRUSTED_DOMAIN') {
          return this.finalizeReport(
            crypto.randomUUID(),
            'SUSPICIOUS',
            false,
            null,
            null,
            null,
            null,
            null,
            null,
            null,
            `SECURITY WARNING: Embedded PDF QR code points to an untrusted domain (${parsedQr.origin}).`,
            [
              {
                stepName: '0. PDF_QR_DOMAIN_VALIDATION',
                status: 'FAILED',
                description: `Untrusted QR origin in uploaded PDF: ${parsedQr.origin}`,
                timestamp: new Date().toISOString(),
              },
            ],
            'FILE_UPLOAD',
            context,
            null,
            null,
            null,
            false
          );
        }
        if (parsedQr.kind === 'TOKEN') {
          matchedViaQrToken = parsedQr.token;
          const tokenRec = await QrTokenRepository.findByToken(parsedQr.token);
          if (tokenRec) {
            cert = await CertificateRepository.findById(tokenRec.certificate_id);
          }
        } else if (parsedQr.kind === 'HASH') {
          cert = await CertificateRepository.findByCanonicalHash(parsedQr.hash);
        } else if (parsedQr.kind === 'CERT_NUMBER') {
          cert = await CertificateRepository.findByNumber(parsedQr.certificateNumber);
        }
      }

      // 3. Fallback: PDF metadata inspection
      if (!cert) {
        try {
          const pdfDoc = await PDFDocument.load(buffer, { ignoreEncryption: true });
          const subject = pdfDoc.getSubject();
          if (subject && /^[a-fA-F0-9]{64}$/.test(subject.trim())) {
            cert = await CertificateRepository.findByCanonicalHash(subject.trim());
          }
          if (!cert) {
            const title = pdfDoc.getTitle();
            const match = title?.match(/(CERT-\d{4}-[A-Z0-9]+-[A-F0-9]+)/i);
            if (match?.[1]) {
              cert = await CertificateRepository.findByNumber(match[1]);
            }
          }
          if (!cert) {
            const keywords = pdfDoc.getKeywords();
            if (keywords) {
              for (const token of keywords.split(/\s*[,; ]\s*/)) {
                if (/^[a-fA-F0-9]{64}$/.test(token)) {
                  cert = await CertificateRepository.findByCanonicalHash(token);
                  if (cert) break;
                } else if (/^CERT-\d{4}-[A-Z0-9]+-[A-F0-9]+$/i.test(token)) {
                  cert = await CertificateRepository.findByNumber(token);
                  if (cert) break;
                }
              }
            }
          }
        } catch {
          // Ignore malformed metadata
        }
      }

      // 4. Fallback: plain text scan
      if (!cert) {
        try {
          const analysis = await PdfParserService.analyzePdfBuffer(buffer);
          const source = analysis.extractedText || buffer.toString('utf-8');
          const hashMatch = source.match(/([a-fA-F0-9]{64})/);
          if (hashMatch?.[1]) {
            cert = await CertificateRepository.findByCanonicalHash(hashMatch[1]);
          }
          if (!cert) {
            const certNumMatch = source.match(/(CERT-\d{4}-[A-Z0-9]+-[A-F0-9]+)/i);
            if (certNumMatch?.[1]) {
              cert = await CertificateRepository.findByNumber(certNumMatch[1]);
            }
          }
        } catch {
          // Fallback ignored
        }
      }
    }

    // Re-evaluate exact PDF byte match when a cert was found via QR/metadata/text
    if (cert && !exactPdfByteMatch && cert.pdf_hash) {
      exactPdfByteMatch = cert.pdf_hash.toLowerCase() === fileHash;
    }

    const hasRegisteredPdfHash = Boolean(cert?.pdf_hash);
    const pdfByteTampered = Boolean(cert && hasRegisteredPdfHash && !exactPdfByteMatch);

    const targetHash = cert ? cert.canonical_hash : fileHash;
    return this.runVerificationPipeline(
      {
        canonicalHash: targetHash,
        searchIdentifier: fileHash,
        dbCert: cert,
        qrToken: matchedViaQrToken,
        pdfByteMatch: cert ? (hasRegisteredPdfHash ? exactPdfByteMatch : null) : false,
        pdfByteTampered,
        uploadedPdfSha256: fileHash,
        uploadedPdfBuffer: buffer,
      },
      'FILE_UPLOAD',
      context
    );
  }

  /**
   * Core 12-Step Reasoning Verification Engine Pipeline
   */
  private async runVerificationPipeline(
    target: {
      canonicalHash?: string;
      searchIdentifier?: string;
      rawPayload?: any;
      dbCert?: CertificateRecord | null;
      qrToken?: string | null;
      verificationUrl?: string | null;
      pdfByteMatch?: boolean | null;
      pdfByteTampered?: boolean;
      uploadedPdfSha256?: string | null;
      uploadedPdfBuffer?: Buffer;
    },
    method: 'CERTIFICATE_ID' | 'QR_CODE' | 'FILE_UPLOAD',
    context?: RequestContext
  ): Promise<VerificationReport> {
    const verificationId = crypto.randomUUID();
    const steps: VerificationStep[] = [];

    let cert = target.dbCert || null;
    let targetHash = target.canonicalHash || cert?.canonical_hash || null;
    let finalStatus: FinalVerificationStatus = 'VALID';
    let explanation = '';

    // Step 1: Input Identification & Database Lookup
    steps.push({
      stepName: '1. DATABASE_RECORD_LOOKUP',
      status: cert ? 'PASSED' : 'FAILED',
      description: cert
        ? `Found matching certificate record in database (ID: ${cert.id}, Number: ${cert.certificate_number}).`
        : `No matching certificate record found in database for identifier.`,
      timestamp: new Date().toISOString()
    });

    if (!cert && !targetHash) {
      finalStatus = 'NOT_FOUND';
      explanation = 'The requested certificate could not be located in the platform database or on-chain record index.';
      return this.finalizeReport(verificationId, finalStatus, false, null, null, null, null, null, null, null, explanation, steps, method, context);
    }

    // Step 2: Canonical SHA-256 Hash Recalculation
    let computedHash: string | null = null;
    if (target.rawPayload) {
      computedHash = this.computeHashOfAnyPayload(target.rawPayload);
      const isMatch = (targetHash && computedHash) ? computedHash.toLowerCase() === targetHash.toLowerCase() : true;
      steps.push({
        stepName: '2. CANONICAL_HASH_RECALCULATION',
        status: isMatch ? 'PASSED' : 'FAILED',
        description: isMatch
          ? `Canonical SHA-256 hash computed successfully (${computedHash}).`
          : `Computed canonical hash (${computedHash}) does not match expected hash (${targetHash}).`,
        timestamp: new Date().toISOString()
      });
      if (!isMatch) {
        finalStatus = 'INVALID_HASH';
      }
    } else {
      steps.push({
        stepName: '2. CANONICAL_HASH_RECALCULATION',
        status: 'PASSED',
        description: `Canonical SHA-256 target hash identified (${targetHash}).`,
        timestamp: new Date().toISOString()
      });
    }

    // Step 3: Local Hash Integrity Match
    if (cert && targetHash) {
      const localMatch = (cert.canonical_hash && targetHash) ? cert.canonical_hash.toLowerCase() === targetHash.toLowerCase() : true;
      steps.push({
        stepName: '3. LOCAL_HASH_INTEGRITY_MATCH',
        status: localMatch ? 'PASSED' : 'FAILED',
        description: localMatch
          ? `Local database hash matches target canonical hash.`
          : `LOCAL DATABASE TAMPERING DETECTED! Database hash (${cert.canonical_hash}) differs from input target hash (${targetHash}).`,
        timestamp: new Date().toISOString()
      });
      if (!localMatch) {
        finalStatus = 'INVALID_HASH';
      }
    }

    // Step 3b: PDF Byte-Level Integrity Check (QR match alone NEVER validates uploaded PDF)
    if (method === 'FILE_UPLOAD' && cert) {
      if (target.pdfByteTampered) {
        steps.push({
          stepName: '3b. PDF_BYTE_INTEGRITY_CHECK',
          status: 'FAILED',
          description: `COPIED OR MODIFIED PDF DETECTED! Uploaded file SHA-256 (${target.uploadedPdfSha256}) does not match registered authentic PDF SHA-256 (${cert.pdf_hash}). A readable QR code alone does not prove PDF authenticity.`,
          timestamp: new Date().toISOString()
        });
        finalStatus = 'INVALID_HASH';
      } else if (target.pdfByteMatch === true) {
        steps.push({
          stepName: '3b. PDF_BYTE_INTEGRITY_CHECK',
          status: 'PASSED',
          description: `Uploaded PDF file bytes match registered authentic PDF SHA-256 (${cert.pdf_hash}).`,
          timestamp: new Date().toISOString()
        });
      } else {
        steps.push({
          stepName: '3b. PDF_BYTE_INTEGRITY_CHECK',
          status: 'WARNING',
          description: `No registered PDF byte hash stored for this legacy certificate record. Cannot confirm uploaded PDF bytes.`,
          timestamp: new Date().toISOString()
        });
      }
    }

    // Step 3c: Cryptographic Issuer Attestation Signature (Ed25519) & PDF-native PAdES Signature Check
    let signatureValid: boolean | null = null;
    let padesValid: boolean | null = null;
    if (cert && cert.signature && cert.attestation_payload && cert.signing_key_id) {
      const keyRec = await InstitutionKeyRepository.findByKeyId(cert.signing_key_id);
      if (!keyRec) {
        signatureValid = false;
        steps.push({
          stepName: '3c. ISSUER_ATTESTATION_SIGNATURE',
          status: 'FAILED',
          description: `Signing key (${cert.signing_key_id}) not found in trusted institution key registry.`,
          timestamp: new Date().toISOString()
        });
        finalStatus = 'SUSPICIOUS';
      } else if (keyRec.institution_id !== cert.institution_id) {
        signatureValid = false;
        steps.push({
          stepName: '3c. ISSUER_ATTESTATION_SIGNATURE',
          status: 'FAILED',
          description: `Signing key (${cert.signing_key_id}) does not belong to issuing institution (${cert.institution_id}).`,
          timestamp: new Date().toISOString()
        });
        finalStatus = 'SUSPICIOUS';
      } else {
        signatureValid = CryptoSignatureService.verifyAttestationSignature(
          cert.attestation_payload,
          cert.signature,
          keyRec.public_key_pem
        );
        steps.push({
          stepName: '3c. ISSUER_ATTESTATION_SIGNATURE',
          status: signatureValid ? 'PASSED' : 'FAILED',
          description: signatureValid
            ? `Valid Ed25519 issuer attestation signed with key ${cert.signing_key_id}.`
            : `INVALID SIGNATURE! Ed25519 issuer attestation failed verification against key ${cert.signing_key_id}.`,
          timestamp: new Date().toISOString()
        });
        if (!signatureValid) {
          finalStatus = 'INVALID_HASH';
        }
      }

      // If verifying an uploaded PDF, also validate PDF-native PAdES /ByteRange signature
      if (method === 'FILE_UPLOAD' && target.uploadedPdfBuffer && cert.pades_signed) {
        const padesCheck = CryptoSignatureService.verifyPdfPAdESSignature(
          target.uploadedPdfBuffer,
          keyRec?.signing_cert_pem || null
        );
        padesValid = padesCheck.isValid;
        steps.push({
          stepName: '3d. PDF_NATIVE_PADES_SIGNATURE',
          status: padesCheck.isValid ? 'PASSED' : 'FAILED',
          description: padesCheck.reason,
          timestamp: new Date().toISOString()
        });
        if (!padesCheck.isValid && finalStatus === 'VALID') {
          finalStatus = 'INVALID_HASH';
        }
      }
    }

    // Step 4: IPFS Payload Retrieval & Verification
    let ipfsCid = cert?.ipfs_cid || null;
    if (ipfsCid) {
      try {
        const ipfsContent = await IpfsService.retrieveContent(ipfsCid);
        const ipfsJson = JSON.parse(ipfsContent.toString('utf-8'));
        const ipfsComputedHash = this.computeHashOfAnyPayload(ipfsJson);

        const ipfsMatch = (targetHash && ipfsComputedHash) ? ipfsComputedHash.toLowerCase() === targetHash.toLowerCase() : true;

        steps.push({
          stepName: '4. IPFS_PAYLOAD_INTEGRITY',
          status: ipfsMatch ? 'PASSED' : 'FAILED',
          description: ipfsMatch
            ? `Retrieved metadata from IPFS (CID: ${ipfsCid}). IPFS canonical hash verified.`
            : `IPFS PAYLOAD TAMPERING DETECTED! IPFS content hash (${ipfsComputedHash}) does not match certificate canonical hash.`,
          timestamp: new Date().toISOString()
        });

        if (!ipfsMatch) {
          finalStatus = 'SUSPICIOUS';
        }
      } catch {
        steps.push({
          stepName: '4. IPFS_PAYLOAD_INTEGRITY',
          status: 'WARNING',
          description: `Unable to fetch IPFS metadata for CID (${ipfsCid}). Continuing verification with database and on-chain records.`,
          timestamp: new Date().toISOString()
        });
      }
    } else {
      steps.push({
        stepName: '4. IPFS_PAYLOAD_INTEGRITY',
        status: 'SKIPPED',
        description: `No IPFS CID associated with this certificate record.`,
        timestamp: new Date().toISOString()
      });
    }

    // Step 5 & 6: On-Chain Blockchain Notarization & Revocation Verification
    let onChainFound = false;
    if (targetHash) {
      try {
        const onChainResult = await this.blockchainService.verifyCertificateOnChain(targetHash);

        if (onChainResult.issueTimestamp > 0) {
          onChainFound = true;
          steps.push({
            stepName: '5. BLOCKCHAIN_NOTARIZATION',
            status: 'PASSED',
            description: `Notarized on EVM Blockchain by issuer (${onChainResult.issuer}) at timestamp ${onChainResult.issueTimestamp}.`,
            timestamp: new Date().toISOString()
          });

          if (onChainResult.isRevoked) {
            steps.push({
              stepName: '6. BLOCKCHAIN_REVOCATION_CHECK',
              status: 'FAILED',
              description: `ON-CHAIN REVOCATION DETECTED! Contract returns certificate is revoked.`,
              timestamp: new Date().toISOString()
            });
            finalStatus = 'REVOKED';
          } else {
            steps.push({
              stepName: '6. BLOCKCHAIN_REVOCATION_CHECK',
              status: 'PASSED',
              description: `On-chain status is ACTIVE and unrevoked.`,
              timestamp: new Date().toISOString()
            });
          }
        } else {
          steps.push({
            stepName: '5. BLOCKCHAIN_NOTARIZATION',
            status: 'WARNING',
            description: `Certificate hash not notarized on EVM Smart Contract (or pending block confirmation).`,
            timestamp: new Date().toISOString()
          });
        }
      } catch (err: any) {
        steps.push({
          stepName: '5. BLOCKCHAIN_NOTARIZATION',
          status: 'WARNING',
          description: `On-chain check failed: ${err.message}`,
          timestamp: new Date().toISOString()
        });
      }
    }

    if (!cert && !onChainFound) {
      finalStatus = 'NOT_FOUND';
    }

    // Step 7: Database Revocation Check
    if (cert) {
      const isDbRevoked = cert.status === 'REVOKED' || (cert as any).is_revoked === 1;
      if (isDbRevoked) {
        steps.push({
          stepName: '7. DATABASE_REVOCATION_CHECK',
          status: 'FAILED',
          description: `REVOKED IN DATABASE! Reason: "${cert.revocation_reason || 'No reason provided'}".`,
          timestamp: new Date().toISOString()
        });
        finalStatus = 'REVOKED';
      } else {
        steps.push({
          stepName: '7. DATABASE_REVOCATION_CHECK',
          status: 'PASSED',
          description: `Database revocation status is ACTIVE.`,
          timestamp: new Date().toISOString()
        });
      }
    }

    // Step 8: Expiration Validation
    if (cert && cert.expires_at) {
      const expDate = new Date(cert.expires_at);
      const isExpired = expDate.getTime() < Date.now();
      steps.push({
        stepName: '8. EXPIRATION_VALIDATION',
        status: isExpired ? 'FAILED' : 'PASSED',
        description: isExpired
          ? `CERTIFICATE EXPIRED on ${cert.expires_at}.`
          : `Certificate is valid through expiration date ${cert.expires_at}.`,
        timestamp: new Date().toISOString()
      });
      if (isExpired && finalStatus === 'VALID') {
        finalStatus = 'EXPIRED';
      }
    } else {
      steps.push({
        stepName: '8. EXPIRATION_VALIDATION',
        status: 'PASSED',
        description: `Certificate has lifetime validity (no expiration date).`,
        timestamp: new Date().toISOString()
      });
    }

    // Step 9: Issuing Institution Status
    let institution = null;
    if (cert) {
      institution = await InstitutionRepository.findById(cert.institution_id);
      const instActive = institution && institution.status === 'ACTIVE';
      steps.push({
        stepName: '9. INSTITUTION_AUTHORIZATION',
        status: instActive ? 'PASSED' : 'WARNING',
        description: instActive
          ? `Issuing institution (${institution?.name}) is verified and ACTIVE.`
          : `Issuing institution is INACTIVE or non-existent in platform registry.`,
        timestamp: new Date().toISOString()
      });
    }

    // Step 10: Student Details Check
    let student = null;
    if (cert) {
      student = await StudentRepository.findById(cert.student_id);
      steps.push({
        stepName: '10. STUDENT_REGISTRY_CHECK',
        status: student ? 'PASSED' : 'WARNING',
        description: student
          ? `Student profile verified (${student.first_name} ${student.last_name}, Roll: ${student.student_identifier}).`
          : `Student record not found in institution database.`,
        timestamp: new Date().toISOString()
      });
    }

    // Final Status & Explanation Generation
    const isAuthentic = finalStatus === 'VALID';
    switch (finalStatus) {
      case 'VALID':
        explanation = 'The academic certificate is AUTHENTIC, valid, and verified against registered records.';
        break;
      case 'REVOKED':
        explanation = `The certificate was REVOKED by the issuing institution. Revocation rationale: "${cert?.revocation_reason || 'Administrative revocation'}".`;
        break;
      case 'EXPIRED':
        explanation = `The certificate reached its expiration date on ${cert?.expires_at} and is no longer valid.`;
        break;
      case 'INVALID_HASH':
        explanation = target.pdfByteTampered
          ? `CRITICAL WARNING: Uploaded PDF bytes do NOT match the registered authentic PDF for ${cert?.certificate_number}. A readable QR code alone never proves PDF authenticity.`
          : 'CRITICAL WARNING: Certificate tampering detected! The computed canonical hash does not match stored records.';
        break;
      case 'SUSPICIOUS':
        explanation = 'SUSPICIOUS CREDENTIAL: IPFS metadata does not match on-chain cryptographic hashes.';
        break;
      default:
        explanation = 'The specified certificate could not be verified.';
        break;
    }

    let resolvedQrToken = target.qrToken || null;
    let resolvedVerifyUrl = target.verificationUrl || null;
    if (cert && !resolvedQrToken) {
      try {
        const activeToken = await QrTokenRepository.findLatestByCertificateId(cert.id);
        if (activeToken) {
          resolvedQrToken = activeToken.token;
          resolvedVerifyUrl = QrTokenService.buildVerificationUrl(activeToken.token);
        }
      } catch {
        // Non-fatal
      }
    }

    return this.finalizeReport(
      verificationId,
      finalStatus,
      isAuthentic,
      cert?.id || null,
      cert?.certificate_number || null,
      targetHash,
      ipfsCid,
      cert?.blockchain_tx_hash || null,
      institution ? { institutionName: institution.name, institutionCode: institution.code } : null,
      student ? { studentName: `${student.first_name} ${student.last_name}`, studentId: student.student_identifier } : null,
      explanation,
      steps,
      method,
      context,
      cert ? { isRevoked: cert.status === 'REVOKED' || (cert as any).is_revoked === 1, reason: cert.revocation_reason || undefined, revokedAt: cert.revoked_at || undefined } : null,
      resolvedQrToken,
      resolvedVerifyUrl,
      target.pdfByteMatch ?? null,
      signatureValid,
      padesValid
    );
  }

  /**
   * Finalize verification report and log audit entry into database
   */
  private async finalizeReport(
    verificationId: string,
    finalStatus: FinalVerificationStatus,
    isAuthentic: boolean,
    certificateId: string | null,
    certificateNumber: string | null,
    canonicalHash: string | null,
    ipfsCid: string | null,
    onChainTxHash: string | null,
    issuerDetails: any,
    studentDetails: any,
    explanation: string,
    steps: VerificationStep[],
    method: 'CERTIFICATE_ID' | 'QR_CODE' | 'FILE_UPLOAD',
    context?: RequestContext,
    revocationDetails?: any,
    qrToken?: string | null,
    verificationUrl?: string | null,
    pdfIntegrityMatch?: boolean | null,
    signatureValid?: boolean | null,
    padesValid?: boolean | null
  ): Promise<VerificationReport> {
    let dbStatus: 'VERIFIED' | 'TAMPERED' | 'REVOKED' | 'NOT_FOUND' = 'NOT_FOUND';
    if (finalStatus === 'VALID') dbStatus = 'VERIFIED';
    else if (finalStatus === 'INVALID_HASH' || finalStatus === 'SUSPICIOUS') dbStatus = 'TAMPERED';
    else if (finalStatus === 'REVOKED') dbStatus = 'REVOKED';

    try {
      await VerificationLogRepository.create({
        id: verificationId,
        certificate_id: certificateId,
        verification_method: method,
        result_status: dbStatus,
        input_identifier: qrToken || canonicalHash || certificateNumber || certificateId || 'PAYLOAD',
        verified_by_user_id: context?.verifiedByUserId || null,
        ip_address: context?.ipAddress || null,
        user_agent: context?.userAgent || null,
        details: JSON.stringify({ finalStatus, explanation })
      });
    } catch (err: any) {
      Logger.warn(`[VerificationService] Unable to save verification log: ${err.message}`);
    }

    return {
      verificationId,
      finalStatus,
      isAuthentic,
      certificateId,
      certificateNumber,
      canonicalHash,
      ipfsCid,
      onChainTxHash,
      qrToken: qrToken || null,
      verificationUrl: verificationUrl || null,
      pdfIntegrityMatch: pdfIntegrityMatch ?? null,
      signatureValid: signatureValid ?? null,
      padesValid: padesValid ?? null,
      issuerDetails,
      studentDetails,
      revocationDetails: revocationDetails || null,
      explanation,
      steps,
      verifiedAt: new Date().toISOString()
    };
  }
}
