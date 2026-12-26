import crypto from 'crypto';
import forge from 'node-forge';
import { PDFArray, PDFDocument, PDFHexString, PDFName, PDFString } from 'pdf-lib';
import { env } from '../config/env.js';
import { canonicalizeJSON } from '../utils/canonicalize.js';
import { InstitutionKeyRecord, InstitutionKeyRepository } from '../repositories/InstitutionKeyRepository.js';

const SIGNATURE_PLACEHOLDER_BYTES = 4096;
const SIGNATURE_PLACEHOLDER_HEX_LEN = SIGNATURE_PLACEHOLDER_BYTES * 2;
const BYTERANGE_PLACEHOLDER = '[0 0000000000 0000000000 0000000000]';

export interface AttestationPayloadInput {
  certificateId: string;
  certificateNumber: string;
  institutionId: string;
  institutionCode: string;
  canonicalHash: string;
  originalPdfHash: string | null;
  generatedPdfHash: string;
  issuedAt: string;
  signingKeyId: string;
}

export interface SignedAttestationResult {
  attestationJson: string;
  signatureBase64: string;
  signingKeyId: string;
  algorithm: 'ED25519';
}

export interface PAdESSignResult {
  signedPdfBuffer: Buffer;
  generatedPdfHash: string;
  signingKeyId: string;
  byteRange: [number, number, number, number];
}

export interface PAdESVerificationResult {
  hasSignature: boolean;
  isValid: boolean;
  byteRangeValid: boolean;
  signedRevisionIntact: boolean;
  digestMatches: boolean;
  cryptoSignatureValid: boolean;
  issuerMatched: boolean | null;
  byteRange: [number, number, number, number] | null;
  signerCommonName: string | null;
  signerCertFingerprintSha256: string | null;
  reason: string;
}

function getMasterEncryptionKey(): Buffer {
  const hex = (env.CERTIFICATE_ENCRYPTION_KEY || '').trim();
  if (!/^[a-fA-F0-9]{64}$/.test(hex)) {
    throw new Error('CERTIFICATE_ENCRYPTION_KEY must be a valid 64-character hex string (32 bytes)');
  }
  return Buffer.from(hex, 'hex');
}

function encryptSecret(plaintext: string): string {
  const key = getMasterEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
}

function decryptSecret(encoded: string): string {
  const parts = encoded.split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted key envelope format');
  }
  const [ivHex, tagHex, dataHex] = parts;
  const key = getMasterEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

function sha256Hex(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex').toLowerCase();
}

function certFingerprintSha256(certPem: string): string {
  const normalized = certPem
    .replace(/-----BEGIN CERTIFICATE-----/g, '')
    .replace(/-----END CERTIFICATE-----/g, '')
    .replace(/\s+/g, '');
  return sha256Hex(Buffer.from(normalized, 'base64'));
}

function generateInstitutionX509Certificate(institutionName: string, institutionCode: string): {
  certPem: string;
  privateKeyPem: string;
} {
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 0x10001 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = crypto.randomBytes(12).toString('hex');
  const now = new Date();
  cert.validity.notBefore = new Date(now.getTime() - 60_000);
  cert.validity.notAfter = new Date(now.getTime() + 3 * 365 * 24 * 60 * 60 * 1000);

  const attrs = [
    { name: 'commonName', value: institutionName.slice(0, 64) },
    { name: 'organizationName', value: institutionCode.slice(0, 64) },
    { shortName: 'OU', value: 'Academic Credential Authority' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.setExtensions([
    { name: 'basicConstraints', cA: false },
    { name: 'keyUsage', digitalSignature: true, nonRepudiation: true },
  ]);
  cert.sign(keys.privateKey, forge.md.sha256.create());

  return {
    certPem: forge.pki.certificateToPem(cert),
    privateKeyPem: forge.pki.privateKeyToPem(keys.privateKey),
  };
}

/**
 * Determine exact DER TLV byte length from the leading tag/length bytes so trailing hex zero-padding is stripped accurately.
 */
function extractDerSequence(paddedBuffer: Buffer): Buffer {
  if (paddedBuffer.length < 4 || paddedBuffer[0] !== 0x30) {
    throw new Error('Signature contents do not start with a valid DER SEQUENCE');
  }
  const lenByte = paddedBuffer[1];
  let headerLen = 2;
  let contentLen = 0;

  if ((lenByte & 0x80) === 0) {
    contentLen = lenByte;
  } else {
    const numLenBytes = lenByte & 0x7f;
    if (numLenBytes === 0 || numLenBytes > 4 || 2 + numLenBytes > paddedBuffer.length) {
      throw new Error('Invalid DER length encoding in signature contents');
    }
    headerLen = 2 + numLenBytes;
    for (let i = 0; i < numLenBytes; i++) {
      contentLen = (contentLen << 8) | paddedBuffer[2 + i];
    }
  }

  const totalLen = headerLen + contentLen;
  if (totalLen > paddedBuffer.length || totalLen <= 4) {
    throw new Error('Truncated DER signature payload');
  }
  return paddedBuffer.subarray(0, totalLen);
}

/**
 * Build a detached PKCS#7 / CMS SignedData DER buffer over the provided SHA-256 digest of the PDF byte range.
 */
function buildDetachedPkcs7Der(signedDataBytes: Buffer, certPem: string, privateKeyPem: string): Buffer {
  const cert = forge.pki.certificateFromPem(certPem);
  const privateKey = forge.pki.privateKeyFromPem(privateKeyPem);

  const p7 = forge.pkcs7.createSignedData();
  p7.content = forge.util.createBuffer(signedDataBytes.toString('binary'));
  p7.addCertificate(cert);
  p7.addSigner({
    key: privateKey,
    certificate: cert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      { type: forge.pki.oids.contentType, value: forge.pki.oids.data },
      { type: forge.pki.oids.messageDigest },
      { type: forge.pki.oids.signingTime, value: new Date().toISOString() },
    ],
  });
  p7.sign({ detached: true });

  const derBytes = forge.asn1.toDer(p7.toAsn1()).getBytes();
  return Buffer.from(derBytes, 'binary');
}

export class CryptoSignatureService {
  static computeFileSha256(buffer: Buffer): string {
    return sha256Hex(buffer);
  }

  static getCertFingerprint(certPem: string): string {
    return certFingerprintSha256(certPem);
  }

  /**
   * Retrieve or generate an institution's Ed25519 attestation keypair + RSA-2048 X.509 PAdES signing cert.
   * Private keys are encrypted at rest via AES-256-GCM and NEVER returned to callers outside this service.
   */
  static async getOrCreateInstitutionKeys(
    institutionId: string,
    institutionName: string,
    institutionCode: string
  ): Promise<InstitutionKeyRecord> {
    const existing = await InstitutionKeyRepository.findActiveByInstitution(institutionId);
    if (existing && existing.signing_cert_pem && existing.encrypted_rsa_private_key) {
      return existing;
    }

    const ed = crypto.generateKeyPairSync('ed25519', {
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });

    const keyId = `ed25519-${crypto.createHash('sha256').update(ed.publicKey).digest('hex').slice(0, 16)}`;
    const x509 = generateInstitutionX509Certificate(institutionName, institutionCode);

    return InstitutionKeyRepository.create({
      institution_id: institutionId,
      key_id: keyId,
      algorithm: 'ED25519',
      public_key_pem: ed.publicKey,
      encrypted_private_key: encryptSecret(ed.privateKey),
      signing_cert_pem: x509.certPem,
      encrypted_rsa_private_key: encryptSecret(x509.privateKeyPem),
    });
  }

  /**
   * Build deterministic canonical attestation JSON binding identity, original PDF hash, and finalized PDF hash.
   */
  static buildAttestationJson(input: AttestationPayloadInput): string {
    return canonicalizeJSON({
      version: '1.0',
      type: 'CERTTRUST_ISSUER_ATTESTATION',
      certificateId: input.certificateId,
      certificateNumber: input.certificateNumber,
      institutionId: input.institutionId,
      institutionCode: input.institutionCode,
      canonicalHash: input.canonicalHash.toLowerCase(),
      originalPdfHash: input.originalPdfHash ? input.originalPdfHash.toLowerCase() : null,
      generatedPdfHash: input.generatedPdfHash.toLowerCase(),
      issuedAt: input.issuedAt,
      signingKeyId: input.signingKeyId,
    });
  }

  /**
   * Sign canonical issuer attestation payload with the institution's encrypted Ed25519 private key.
   */
  static async signAttestation(
    institutionId: string,
    institutionName: string,
    institutionCode: string,
    input: Omit<AttestationPayloadInput, 'signingKeyId'>
  ): Promise<SignedAttestationResult> {
    const keyRecord = await this.getOrCreateInstitutionKeys(institutionId, institutionName, institutionCode);
    const privateKeyPem = decryptSecret(keyRecord.encrypted_private_key);
    const attestationJson = this.buildAttestationJson({
      ...input,
      signingKeyId: keyRecord.key_id,
    });

    const sigBuf = crypto.sign(null, Buffer.from(attestationJson, 'utf8'), privateKeyPem);
    return {
      attestationJson,
      signatureBase64: sigBuf.toString('base64'),
      signingKeyId: keyRecord.key_id,
      algorithm: 'ED25519',
    };
  }

  /**
   * Verify an Ed25519 detached issuer attestation signature against a public key PEM.
   */
  static verifyAttestationSignature(
    attestationJson: string,
    signatureBase64: string,
    publicKeyPem: string
  ): boolean {
    try {
      if (!attestationJson || !signatureBase64 || !publicKeyPem) return false;
      const sigBuf = Buffer.from(signatureBase64, 'base64');
      return crypto.verify(null, Buffer.from(attestationJson, 'utf8'), publicKeyPem, sigBuf);
    } catch {
      return false;
    }
  }

  /**
   * Embed a PDF-native detached PAdES/CMS signature (/SubFilter /ETSI.CAdES.detached) with exact /ByteRange.
   * Note: PDFs can always be copied or edited in external software; this makes ANY unauthorized edit detectable.
   */
  static async signPdfWithPAdES(
    pdfBuffer: Buffer,
    options: {
      institutionId: string;
      institutionName: string;
      institutionCode: string;
      reason?: string;
      contactInfo?: string;
    }
  ): Promise<PAdESSignResult> {
    const keyRecord = await this.getOrCreateInstitutionKeys(
      options.institutionId,
      options.institutionName,
      options.institutionCode
    );
    if (!keyRecord.signing_cert_pem || !keyRecord.encrypted_rsa_private_key) {
      throw new Error('Institution X.509 signing certificate is unavailable');
    }
    const rsaPrivateKeyPem = decryptSecret(keyRecord.encrypted_rsa_private_key);

    const pdfDoc = await PDFDocument.load(pdfBuffer, { updateMetadata: false });
    const pages = pdfDoc.getPages();
    if (pages.length === 0) {
      throw new Error('Cannot sign PDF with zero pages');
    }
    const firstPage = pages[0];

    // Create signature dictionary using exact fixed-width placeholders patched after serialization
    const sigDict = pdfDoc.context.obj({
      Type: PDFName.of('Sig'),
      Filter: PDFName.of('Adobe.PPKLite'),
      SubFilter: PDFName.of('ETSI.CAdES.detached'),
      ByteRange: PDFString.of('CERTTRUST_BR_PLACEHOLDER_0000000000000000'),
      Contents: PDFHexString.of('0'.repeat(SIGNATURE_PLACEHOLDER_HEX_LEN)),
      Name: PDFString.of(options.institutionName),
      Reason: PDFString.of(options.reason || 'Official Academic Credential Issuance'),
      Location: PDFString.of(options.institutionCode),
      M: PDFString.of(`D:${new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`),
    });
    const sigDictRef = pdfDoc.context.register(sigDict);

    const widgetDict = pdfDoc.context.obj({
      Type: PDFName.of('Annot'),
      Subtype: PDFName.of('Widget'),
      FT: PDFName.of('Sig'),
      Rect: [0, 0, 0, 0],
      V: sigDictRef,
      T: PDFString.of(`CertTrustSig_${options.institutionCode}`),
      F: 4,
      P: firstPage.ref,
    });
    const widgetRef = pdfDoc.context.register(widgetDict);

    const existingAnnots = firstPage.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (existingAnnots) {
      existingAnnots.push(widgetRef);
    } else {
      firstPage.node.set(PDFName.of('Annots'), pdfDoc.context.obj([widgetRef]));
    }

    pdfDoc.catalog.set(
      PDFName.of('AcroForm'),
      pdfDoc.context.obj({
        Fields: [widgetRef],
        SigFlags: 3,
      })
    );

    const serialized = Buffer.from(await pdfDoc.save({ useObjectStreams: false }));
    let pdfLatin = serialized.toString('latin1');

    // Replace literal placeholder PDF string with fixed-length /ByteRange array slot
    const brMarker = '(CERTTRUST_BR_PLACEHOLDER_0000000000000000)';
    const brMarkerIdx = pdfLatin.indexOf(brMarker);
    if (brMarkerIdx === -1) {
      throw new Error('Failed to locate PDF ByteRange placeholder');
    }
    const targetBrText = BYTERANGE_PLACEHOLDER.padEnd(brMarker.length, ' ');
    pdfLatin = pdfLatin.slice(0, brMarkerIdx) + targetBrText + pdfLatin.slice(brMarkerIdx + brMarker.length);

    const patchedBuf = Buffer.from(pdfLatin, 'latin1');

    // Locate the exact hex placeholder `<0000...>`
    const contentsTag = `/Contents <${'0'.repeat(SIGNATURE_PLACEHOLDER_HEX_LEN)}>`;
    const contentsTagIdx = patchedBuf.indexOf(contentsTag, 0, 'latin1');
    if (contentsTagIdx === -1) {
      throw new Error('Failed to locate PDF signature /Contents placeholder');
    }
    const contentsStart = contentsTagIdx + '/Contents '.length; // index of '<'
    const contentsEnd = contentsStart + 1 + SIGNATURE_PLACEHOLDER_HEX_LEN + 1; // index right after '>'

    const b0 = 0;
    const b1 = contentsStart;
    const b2 = contentsEnd;
    const b3 = patchedBuf.length - contentsEnd;
    const byteRangeStr = `[${b0} ${b1} ${b2} ${b3}]`;
    if (byteRangeStr.length > brMarker.length) {
      throw new Error('Computed ByteRange string exceeds reserved placeholder size');
    }
    const paddedByteRange = byteRangeStr.padEnd(brMarker.length, ' ');
    patchedBuf.write(paddedByteRange, brMarkerIdx, brMarker.length, 'latin1');

    // Compute PKCS#7 detached signature strictly over [b0..b1) + [b2..b2+b3)
    const signedBytes = Buffer.concat([
      patchedBuf.subarray(b0, b0 + b1),
      patchedBuf.subarray(b2, b2 + b3),
    ]);
    const pkcs7Der = buildDetachedPkcs7Der(signedBytes, keyRecord.signing_cert_pem, rsaPrivateKeyPem);
    const pkcs7Hex = pkcs7Der.toString('hex').toUpperCase();
    if (pkcs7Hex.length > SIGNATURE_PLACEHOLDER_HEX_LEN) {
      throw new Error(`PKCS#7 signature (${pkcs7Hex.length} hex chars) exceeds reserved placeholder`);
    }

    const paddedHex = pkcs7Hex.padEnd(SIGNATURE_PLACEHOLDER_HEX_LEN, '0');
    patchedBuf.write(paddedHex, contentsStart + 1, SIGNATURE_PLACEHOLDER_HEX_LEN, 'latin1');

    return {
      signedPdfBuffer: patchedBuf,
      generatedPdfHash: sha256Hex(patchedBuf),
      signingKeyId: keyRecord.key_id,
      byteRange: [b0, b1, b2, b3],
    };
  }

  /**
   * Validate a PDF-native PAdES/CMS detached signature:
   * - ByteRange integrity (no trailing unsigned revisions or truncation)
   * - PKCS#7 DER decoding
   * - SHA-256 messageDigest match against signed byte slice
   * - RSA cryptographic signature over DER authenticatedAttributes
   * - Optional expected issuer X.509 certificate fingerprint match
   */
  static verifyPdfPAdESSignature(pdfBuffer: Buffer, expectedCertPem?: string | null): PAdESVerificationResult {
    const emptyResult = (reason: string, partial?: Partial<PAdESVerificationResult>): PAdESVerificationResult => ({
      hasSignature: false,
      isValid: false,
      byteRangeValid: false,
      signedRevisionIntact: false,
      digestMatches: false,
      cryptoSignatureValid: false,
      issuerMatched: null,
      byteRange: null,
      signerCommonName: null,
      signerCertFingerprintSha256: null,
      reason,
      ...partial,
    });

    const text = pdfBuffer.toString('latin1');
    const brMatch = text.match(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/);
    if (!brMatch) {
      return emptyResult('No PDF-native /ByteRange signature found in document');
    }

    const b0 = parseInt(brMatch[1], 10);
    const b1 = parseInt(brMatch[2], 10);
    const b2 = parseInt(brMatch[3], 10);
    const b3 = parseInt(brMatch[4], 10);
    const byteRange: [number, number, number, number] = [b0, b1, b2, b3];

    if (b0 !== 0 || b1 <= 0 || b2 <= b1 || b3 <= 0) {
      return emptyResult('Invalid /ByteRange offsets in PDF signature', { hasSignature: true, byteRange });
    }

    if (b2 + b3 !== pdfBuffer.length) {
      return emptyResult(
        `Unsigned revision or truncation detected: ByteRange ends at ${b2 + b3} bytes, but file length is ${pdfBuffer.length} bytes`,
        { hasSignature: true, byteRange, byteRangeValid: false, signedRevisionIntact: false }
      );
    }

    if (pdfBuffer[b1] !== 0x3c /* '<' */ || pdfBuffer[b2 - 1] !== 0x3e /* '>' */) {
      return emptyResult('Malformed /Contents signature hex delimiter boundaries', {
        hasSignature: true,
        byteRange,
        byteRangeValid: false,
      });
    }

    const hexPayload = pdfBuffer.subarray(b1 + 1, b2 - 1).toString('latin1').trim();
    if (!/^[0-9a-fA-F]+$/.test(hexPayload) || hexPayload.length % 2 !== 0) {
      return emptyResult('Corrupted non-hex bytes in PDF signature /Contents', {
        hasSignature: true,
        byteRange,
        byteRangeValid: true,
      });
    }

    let derBuf: Buffer;
    let p7Msg: forge.pkcs7.PkcsSignedData;
    try {
      const paddedBuf = Buffer.from(hexPayload, 'hex');
      derBuf = extractDerSequence(paddedBuf);
      const asn1 = forge.asn1.fromDer(derBuf.toString('binary'));
      p7Msg = forge.pkcs7.messageFromAsn1(asn1) as unknown as forge.pkcs7.PkcsSignedData;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return emptyResult(`Invalid PKCS#7 signature structure: ${msg}`, {
        hasSignature: true,
        byteRange,
        byteRangeValid: true,
      });
    }

    const certs = (p7Msg as unknown as { certificates?: forge.pki.Certificate[] }).certificates || [];
    if (certs.length === 0) {
      return emptyResult('PDF signature contains no signer X.509 certificate', {
        hasSignature: true,
        byteRange,
        byteRangeValid: true,
      });
    }

    const signerCert = certs[0];
    const signerCertPem = forge.pki.certificateToPem(signerCert);
    const signerFingerprint = certFingerprintSha256(signerCertPem);
    const cnField = signerCert.subject.getField('CN');
    const signerCommonName = cnField ? String(cnField.value) : null;

    let issuerMatched: boolean | null = null;
    if (expectedCertPem) {
      issuerMatched = signerFingerprint === certFingerprintSha256(expectedCertPem);
    }

    // Recompute SHA-256 of exact signed byte range
    const signedBytes = Buffer.concat([
      pdfBuffer.subarray(b0, b0 + b1),
      pdfBuffer.subarray(b2, b2 + b3),
    ]);
    const actualDigestHex = sha256Hex(signedBytes);

    // Inspect raw ASN.1 SignerInfo to extract authenticatedAttributes, messageDigest, and signature
    const rawSigners = (p7Msg as unknown as { rawCapture?: { signerInfos?: forge.asn1.Asn1[] } }).rawCapture?.signerInfos;
    if (!rawSigners || rawSigners.length === 0) {
      return emptyResult('PKCS#7 SignedData is missing SignerInfo entry', {
        hasSignature: true,
        byteRange,
        byteRangeValid: true,
        signerCommonName,
        signerCertFingerprintSha256: signerFingerprint,
        issuerMatched,
      });
    }

    let digestMatches = false;
    let cryptoSignatureValid = false;

    try {
      const signerInfoAsn1 = rawSigners[0];
      const siChildren = signerInfoAsn1.value as forge.asn1.Asn1[];
      // Find context-specific [0] authenticatedAttributes (tagClass = CONTEXT_SPECIFIC, type = 0)
      const authAttrsNode = siChildren.find(
        (n) => n.tagClass === forge.asn1.Class.CONTEXT_SPECIFIC && n.type === 0
      );
      // Last OCTET STRING child is the signature value
      const octetStrings = siChildren.filter(
        (n) => n.tagClass === forge.asn1.Class.UNIVERSAL && n.type === forge.asn1.Type.OCTETSTRING
      );
      const signatureBytes = octetStrings.length > 0 ? String(octetStrings[octetStrings.length - 1].value) : '';

      if (!authAttrsNode || !signatureBytes) {
        return emptyResult('SignerInfo is missing authenticatedAttributes or signature bytes', {
          hasSignature: true,
          byteRange,
          byteRangeValid: true,
          signerCommonName,
          signerCertFingerprintSha256: signerFingerprint,
          issuerMatched,
        });
      }

      // Extract messageDigest attribute (OID 1.2.840.113549.1.9.4)
      const attrNodes = authAttrsNode.value as forge.asn1.Asn1[];
      let embeddedDigestHex: string | null = null;
      for (const attr of attrNodes) {
        const parts = attr.value as forge.asn1.Asn1[];
        if (parts.length >= 2 && parts[0].type === forge.asn1.Type.OID) {
          const oid = forge.asn1.derToOid(String(parts[0].value));
          if (oid === forge.pki.oids.messageDigest) {
            const setChildren = parts[1].value as forge.asn1.Asn1[];
            if (setChildren.length > 0) {
              embeddedDigestHex = Buffer.from(String(setChildren[0].value), 'binary').toString('hex').toLowerCase();
            }
          }
        }
      }

      digestMatches = embeddedDigestHex === actualDigestHex;

      // Per RFC 5652, signature is computed over DER-encoded SET OF Attribute (tag 0x31)
      const authAttrsAsSet = forge.asn1.create(
        forge.asn1.Class.UNIVERSAL,
        forge.asn1.Type.SET,
        true,
        attrNodes
      );
      const authAttrsDer = Buffer.from(forge.asn1.toDer(authAttrsAsSet).getBytes(), 'binary');
      const md = forge.md.sha256.create();
      md.update(authAttrsDer.toString('binary'));

      const pubKey = signerCert.publicKey as forge.pki.rsa.PublicKey;
      cryptoSignatureValid = pubKey.verify(md.digest().bytes(), signatureBytes);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return emptyResult(`Failed to verify PKCS#7 signature mathematics: ${msg}`, {
        hasSignature: true,
        byteRange,
        byteRangeValid: true,
        signerCommonName,
        signerCertFingerprintSha256: signerFingerprint,
        issuerMatched,
      });
    }

    const signedRevisionIntact = digestMatches && cryptoSignatureValid;
    const isValid = signedRevisionIntact && issuerMatched !== false;

    let reason = 'Valid PDF-native PAdES/CMS signature covering entire document revision.';
    if (!digestMatches) {
      reason = 'TAMPERED: Signed PDF byte range digest does not match embedded messageDigest.';
    } else if (!cryptoSignatureValid) {
      reason = 'INVALID_SIGNATURE: Cryptographic signature verification failed against signer certificate.';
    } else if (issuerMatched === false) {
      reason = 'ISSUER_UNTRUSTED: PDF signer certificate does not match registered issuing institution key.';
    }

    return {
      hasSignature: true,
      isValid,
      byteRangeValid: true,
      signedRevisionIntact,
      digestMatches,
      cryptoSignatureValid,
      issuerMatched,
      byteRange,
      signerCommonName,
      signerCertFingerprintSha256: signerFingerprint,
      reason,
    };
  }
}
