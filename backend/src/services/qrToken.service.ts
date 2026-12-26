import crypto from 'crypto';
import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import { PDFParse } from 'pdf-parse';
import { env } from '../config/env.js';
import { QrTokenRecord, QrTokenRepository } from '../repositories/QrTokenRepository.js';

export type ImageQrDecodeResult = {
  decoded: string | null;
  format: 'PNG' | 'JPEG' | 'WEBP' | 'UNKNOWN';
  corrupted: boolean;
  unsupportedServerFormat: boolean;
};

// Base64url opaque token: 24 random bytes = 32 chars (192 bits of entropy)
const OPAQUE_TOKEN_RE = /^[A-Za-z0-9_-]{24,64}$/;
const SHA256_HEX_RE = /^[a-fA-F0-9]{64}$/;
const CERT_NUMBER_RE = /^CERT-\d{4}-[A-Z0-9]+-[A-F0-9]+$/i;

export type ParsedQrPayload =
  | { kind: 'TOKEN'; token: string; sourceUrl?: string }
  | { kind: 'HASH'; hash: string; sourceUrl?: string }
  | { kind: 'CERT_NUMBER'; certificateNumber: string; sourceUrl?: string }
  | { kind: 'JSON'; data: Record<string, unknown> }
  | { kind: 'UNTRUSTED_DOMAIN'; origin: string; raw: string }
  | { kind: 'INVALID'; reason: string };

export class QrTokenService {
  /**
   * Generate a cryptographically secure, unpredictable, URL-safe verification token (192-bit entropy).
   * Contains ZERO personal student information.
   */
  static generateOpaqueToken(): string {
    return crypto.randomBytes(24).toString('base64url');
  }

  static isValidTokenFormat(token: string): boolean {
    return OPAQUE_TOKEN_RE.test((token || '').trim());
  }

  static getAllowedOrigins(): string[] {
    return env.ALLOWED_VERIFY_ORIGINS;
  }

  /**
   * Build the canonical CertTrust public verification URL containing ONLY the opaque token.
   */
  static buildVerificationUrl(token: string, baseUrl = env.PUBLIC_APP_URL): string {
    const cleanBase = baseUrl.replace(/\/+$/, '');
    const parsed = new URL(cleanBase);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Unsupported verification URL protocol: ${parsed.protocol}`);
    }
    if (!this.isValidTokenFormat(token)) {
      throw new Error('Cannot build verification URL with invalid token format');
    }
    return `${parsed.origin}/verify?token=${encodeURIComponent(token.trim())}`;
  }

  /**
   * Issue a unique CSPRNG verification token for a certificate and store it in SQLite.
   */
  static async issueTokenForCertificate(
    certificateId: string,
    expiresAt?: string | null
  ): Promise<{ record: QrTokenRecord; token: string; verificationUrl: string }> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const token = this.generateOpaqueToken();
      const existing = await QrTokenRepository.findByToken(token);
      if (existing) continue;

      const record = await QrTokenRepository.create({
        token,
        certificate_id: certificateId,
        expires_at: expiresAt || null,
      });

      return {
        record,
        token: record.token,
        verificationUrl: this.buildVerificationUrl(record.token),
      };
    }
    throw new Error('Failed to generate unique QR verification token after multiple attempts');
  }

  /**
   * Return the active QR verification token for a certificate (or issue one if none exists yet).
   */
  static async getOrIssueTokenForCertificate(
    certificateId: string
  ): Promise<{ record: QrTokenRecord; token: string; verificationUrl: string }> {
    const active = await QrTokenRepository.findActiveByCertificateId(certificateId);
    if (active) {
      return {
        record: active,
        token: active.token,
        verificationUrl: this.buildVerificationUrl(active.token),
      };
    }
    const latest = await QrTokenRepository.findLatestByCertificateId(certificateId);
    if (latest && latest.status === 'REVOKED') {
      return {
        record: latest,
        token: latest.token,
        verificationUrl: this.buildVerificationUrl(latest.token),
      };
    }
    return this.issueTokenForCertificate(certificateId);
  }

  static async revokeTokensForCertificate(certificateId: string, reason: string): Promise<number> {
    return QrTokenRepository.revokeAllForCertificate(certificateId, reason);
  }

  static async revokeToken(token: string, reason: string): Promise<boolean> {
    return QrTokenRepository.revokeByToken(token, reason);
  }

  /**
   * Validate and parse a QR code payload (verification URL with domain check, raw token, legacy hash/cert number, or JSON).
   * Explicitly rejects untrusted/phishing origins.
   */
  static parseQrPayload(rawInput: string, allowedOrigins = env.ALLOWED_VERIFY_ORIGINS): ParsedQrPayload {
    const trimmed = (rawInput || '').trim();
    if (!trimmed) {
      return { kind: 'INVALID', reason: 'Empty QR code payload' };
    }

    // 1. Check URL payloads (preferred format: https://<allowed-origin>/verify?token=<token>)
    if (/^https?:\/\//i.test(trimmed)) {
      let url: URL;
      try {
        url = new URL(trimmed);
      } catch {
        return { kind: 'INVALID', reason: 'Malformed verification URL in QR code' };
      }

      const normalizedAllowed = new Set(allowedOrigins.map((o) => o.replace(/\/+$/, '').toLowerCase()));
      if (!normalizedAllowed.has(url.origin.toLowerCase())) {
        return { kind: 'UNTRUSTED_DOMAIN', origin: url.origin, raw: trimmed };
      }

      const tokenParam = url.searchParams.get('token');
      if (tokenParam) {
        const cleanToken = tokenParam.trim();
        if (!this.isValidTokenFormat(cleanToken)) {
          return { kind: 'INVALID', reason: 'Invalid verification token format in QR URL' };
        }
        return { kind: 'TOKEN', token: cleanToken, sourceUrl: trimmed };
      }

      const hashParam = url.searchParams.get('hash');
      if (hashParam && SHA256_HEX_RE.test(hashParam.trim())) {
        return { kind: 'HASH', hash: hashParam.trim().toLowerCase(), sourceUrl: trimmed };
      }

      const idParam = url.searchParams.get('id');
      if (idParam && idParam.trim()) {
        return { kind: 'CERT_NUMBER', certificateNumber: idParam.trim(), sourceUrl: trimmed };
      }

      return { kind: 'INVALID', reason: 'Verification URL is missing token, hash, or certificate ID parameter' };
    }

    // 2. JSON payload (legacy)
    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      try {
        const parsed = JSON.parse(trimmed) as Record<string, unknown>;
        return { kind: 'JSON', data: parsed };
      } catch {
        return { kind: 'INVALID', reason: 'Malformed JSON payload in QR code' };
      }
    }

    // 3. Raw 64-char SHA-256 hex (legacy)
    if (SHA256_HEX_RE.test(trimmed)) {
      return { kind: 'HASH', hash: trimmed.toLowerCase() };
    }

    // 4. Raw certificate number (legacy)
    if (CERT_NUMBER_RE.test(trimmed)) {
      return { kind: 'CERT_NUMBER', certificateNumber: trimmed.toUpperCase() };
    }

    // 5. Raw opaque verification token
    if (this.isValidTokenFormat(trimmed)) {
      return { kind: 'TOKEN', token: trimmed };
    }

    return { kind: 'INVALID', reason: 'Unrecognized QR code format' };
  }

  private static decodeQrFromRgba(fullData: Uint8ClampedArray, width: number, height: number): string | null {
    const tryDecode = (data: Uint8ClampedArray, w: number, h: number): string | null => {
      const res = jsQR(data, w, h, { inversionAttempts: 'attemptBoth' });
      return res ? res.data : null;
    };

    // Pass 1: Direct full-frame decode
    const direct = tryDecode(fullData, width, height);
    if (direct) return direct;

    // Pass 2: Contrast-stretched / binarized pass for noisy or paper-tinted scans
    const enhanced = new Uint8ClampedArray(fullData.length);
    let minLum = 255;
    let maxLum = 0;
    for (let i = 0; i < fullData.length; i += 4) {
      const lum = 0.299 * fullData[i] + 0.587 * fullData[i + 1] + 0.114 * fullData[i + 2];
      if (lum < minLum) minLum = lum;
      if (lum > maxLum) maxLum = lum;
    }
    const range = Math.max(1, maxLum - minLum);
    const threshold = minLum + range * 0.52;
    for (let i = 0; i < fullData.length; i += 4) {
      const lum = 0.299 * fullData[i] + 0.587 * fullData[i + 1] + 0.114 * fullData[i + 2];
      const v = lum < threshold ? 0 : 255;
      enhanced[i] = v;
      enhanced[i + 1] = v;
      enhanced[i + 2] = v;
      enhanced[i + 3] = 255;
    }

    const binarized = tryDecode(enhanced, width, height);
    if (binarized) return binarized;

    // Pass 3: Bottom-right quadrant crop (locked CertTrust QR card region)
    if (width >= 200 && height >= 200) {
      const startX = Math.floor(width * 0.6);
      const startY = Math.floor(height * 0.55);
      const cropW = width - startX;
      const cropH = height - startY;
      const cropRaw = new Uint8ClampedArray(cropW * cropH * 4);
      const cropBin = new Uint8ClampedArray(cropW * cropH * 4);

      for (let y = 0; y < cropH; y++) {
        for (let x = 0; x < cropW; x++) {
          const srcIdx = ((startY + y) * width + (startX + x)) * 4;
          const dstIdx = (y * cropW + x) * 4;
          cropRaw[dstIdx] = fullData[srcIdx];
          cropRaw[dstIdx + 1] = fullData[srcIdx + 1];
          cropRaw[dstIdx + 2] = fullData[srcIdx + 2];
          cropRaw[dstIdx + 3] = 255;
          cropBin[dstIdx] = enhanced[srcIdx];
          cropBin[dstIdx + 1] = enhanced[srcIdx + 1];
          cropBin[dstIdx + 2] = enhanced[srcIdx + 2];
          cropBin[dstIdx + 3] = 255;
        }
      }

      const cropResult = tryDecode(cropRaw, cropW, cropH) || tryDecode(cropBin, cropW, cropH);
      if (cropResult) return cropResult;
    }

    return null;
  }

  /**
   * Detect image format from magic bytes and decode QR codes from PNG or JPEG buffers using multi-pass jsQR.
   */
  static decodeQrFromImageBuffer(buffer: Buffer): ImageQrDecodeResult {
    if (!buffer || buffer.length < 12) {
      return { decoded: null, format: 'UNKNOWN', corrupted: true, unsupportedServerFormat: false };
    }

    const isPng =
      buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
      buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a;
    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isWebp =
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';

    if (isPng) {
      try {
        const png = PNG.sync.read(buffer);
        const rgba = new Uint8ClampedArray(png.data.buffer, png.data.byteOffset, png.data.byteLength);
        return {
          decoded: this.decodeQrFromRgba(rgba, png.width, png.height),
          format: 'PNG',
          corrupted: false,
          unsupportedServerFormat: false,
        };
      } catch {
        return { decoded: null, format: 'PNG', corrupted: true, unsupportedServerFormat: false };
      }
    }

    if (isJpeg) {
      try {
        const decodedJpg = jpeg.decode(buffer, { useTArray: true, formatAsRGBA: true });
        if (!decodedJpg || decodedJpg.width <= 0 || decodedJpg.height <= 0) {
          return { decoded: null, format: 'JPEG', corrupted: true, unsupportedServerFormat: false };
        }
        const rgba = new Uint8ClampedArray(
          decodedJpg.data.buffer,
          decodedJpg.data.byteOffset,
          decodedJpg.data.byteLength
        );
        return {
          decoded: this.decodeQrFromRgba(rgba, decodedJpg.width, decodedJpg.height),
          format: 'JPEG',
          corrupted: false,
          unsupportedServerFormat: false,
        };
      } catch {
        return { decoded: null, format: 'JPEG', corrupted: true, unsupportedServerFormat: false };
      }
    }

    if (isWebp) {
      return {
        decoded: null,
        format: 'WEBP',
        corrupted: false,
        unsupportedServerFormat: true,
      };
    }

    return { decoded: null, format: 'UNKNOWN', corrupted: true, unsupportedServerFormat: false };
  }

  /**
   * Backward-compatible PNG/image QR decoder returning the decoded string or null.
   */
  static decodeQrFromPngBuffer(pngBuffer: Buffer): string | null {
    return this.decodeQrFromImageBuffer(pngBuffer).decoded;
  }

  /**
   * Render the first page of a PDF buffer at multiple resolutions and decode its embedded QR code.
   */
  static async decodeQrFromPdfBuffer(pdfBuffer: Buffer): Promise<string | null> {
    if (!pdfBuffer || pdfBuffer.length < 16) return null;
    const parser = new PDFParse({ data: pdfBuffer });
    try {
      const scales = [2.0, 1.5, 1.0];
      for (const scale of scales) {
        const shot = await parser.getScreenshot({ scale });
        if (shot.pages.length > 0) {
          const pngBuf = Buffer.from(shot.pages[0].data);
          const decoded = this.decodeQrFromPngBuffer(pngBuf);
          if (decoded) return decoded;
        }
      }
      return null;
    } catch {
      return null;
    } finally {
      await parser.destroy();
    }
  }
}
