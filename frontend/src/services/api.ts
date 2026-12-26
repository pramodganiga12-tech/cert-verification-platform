import { VerificationReport } from '../types/verification';
import { safeFetchJson } from '../utils/safeApiResponse';

const API_BASE_URL = '/api';

export class VerificationApiService {
  /**
   * Verify by Canonical SHA-256 Hash
   */
  static async verifyByHash(hash: string): Promise<VerificationReport> {
    return safeFetchJson<VerificationReport>(
      `${API_BASE_URL}/verify/hash`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hash: hash.trim() }),
      },
      'Hash verification request failed'
    );
  }

  /**
   * Verify by Certificate ID or Certificate Number
   */
  static async verifyById(certificateId: string): Promise<VerificationReport> {
    const cleanId = encodeURIComponent(certificateId.trim());
    return safeFetchJson<VerificationReport>(
      `${API_BASE_URL}/verify/${cleanId}`,
      undefined,
      'Certificate ID verification request failed'
    );
  }

  /**
   * Verify by JSON certificate payload string or object
   */
  static async verifyByJSON(jsonPayload: unknown): Promise<VerificationReport> {
    return safeFetchJson<VerificationReport>(
      `${API_BASE_URL}/verify/json`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ certificateData: jsonPayload }),
      },
      'JSON payload verification failed'
    );
  }

  /**
   * Verify by opaque CSPRNG QR Verification Token
   */
  static async verifyByToken(token: string): Promise<VerificationReport> {
    const cleanToken = encodeURIComponent(token.trim());
    return safeFetchJson<VerificationReport>(
      `${API_BASE_URL}/verify/token/${cleanToken}`,
      undefined,
      'Verification token lookup failed'
    );
  }

  /**
   * Verify by QR Code content text
   */
  static async verifyByQR(qrData: string): Promise<VerificationReport> {
    return safeFetchJson<VerificationReport>(
      `${API_BASE_URL}/verify/qr`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ qrData: qrData.trim() }),
      },
      'QR code verification failed'
    );
  }

  /**
   * Verify by uploading a PNG / JPG / JPEG QR code image (server-side multi-pass fallback)
   */
  static async verifyByQRImage(file: File): Promise<VerificationReport> {
    const formData = new FormData();
    formData.append('image', file);

    return safeFetchJson<VerificationReport>(
      `${API_BASE_URL}/verify/qr-image`,
      {
        method: 'POST',
        body: formData,
      },
      'QR image verification failed'
    );
  }

  /**
   * Verify by PDF file buffer
   */
  static async verifyByPDF(file: File): Promise<VerificationReport> {
    const formData = new FormData();
    formData.append('pdf', file);

    return safeFetchJson<VerificationReport>(
      `${API_BASE_URL}/verify/pdf`,
      {
        method: 'POST',
        body: formData,
      },
      'PDF verification failed'
    );
  }
}
