import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env.js';
import { AppError } from '../errors/AppError.js';
import { Logger } from '../utils/logger.js';
import { canonicalizeJSON } from '../utils/canonicalize.js';

export type IpfsMode = 'DAEMON' | 'PINATA' | 'FALLBACK';

export interface IpfsAddResult {
  cid: string;
  size: number;
  mode: IpfsMode;
}

export interface IpfsHealthResult {
  online: boolean;
  mode: IpfsMode | 'UNAVAILABLE';
  version?: string;
  pinataConfigured: boolean;
  strictMode: boolean;
}

const BASE58_ALPHABET = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';

/**
 * Compute a spec-compliant CIDv0 (SHA-256 multihash 0x12 0x20 + 32-byte digest, Base58BTC encoded).
 * Fixes the prior double-"Qm" prefix bug (`QmQm...`).
 */
export function computeDeterministicCidV0(content: Buffer): string {
  const hashHex = crypto.createHash('sha256').update(content).digest('hex');
  const multihashHex = `1220${hashHex}`;
  let num = BigInt(`0x${multihashHex}`);
  let encoded = '';
  while (num > 0n) {
    const remainder = Number(num % 58n);
    num = num / 58n;
    encoded = BASE58_ALPHABET[remainder] + encoded;
  }
  return encoded;
}

export function isValidCid(cid: string): boolean {
  const trimmed = (cid || '').trim();
  return /^Qm[1-9A-HJ-NP-Za-km-z]{44}$/.test(trimmed) || /^bafy[a-z2-7]{50,}$/.test(trimmed);
}

export class IpfsService {
  private static getFallbackStorageDir(): string {
    const storageDir = path.resolve(__dirname, '../../../database/ipfs_storage');
    if (!fs.existsSync(storageDir)) {
      fs.mkdirSync(storageDir, { recursive: true });
    }
    return storageDir;
  }

  private static hasPinataConfig(): boolean {
    return Boolean(env.PINATA_JWT || (env.PINATA_API_KEY && env.PINATA_SECRET_KEY));
  }

  private static getPinataAuthHeaders(): Record<string, string> {
    if (env.PINATA_JWT) {
      return { Authorization: `Bearer ${env.PINATA_JWT}` };
    }
    return {
      pinata_api_key: env.PINATA_API_KEY,
      pinata_secret_api_key: env.PINATA_SECRET_KEY,
    };
  }

  static async checkNodeHealth(): Promise<IpfsHealthResult> {
    const pinataConfigured = this.hasPinataConfig();
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 1500);
      const res = await fetch(`${env.IPFS_API_URL}/api/v0/version`, {
        method: 'POST',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const body = (await res.json()) as { Version: string };
        return {
          online: true,
          mode: 'DAEMON',
          version: body.Version,
          pinataConfigured,
          strictMode: env.IPFS_STRICT,
        };
      }
    } catch {
      // Local IPFS daemon unavailable
    }

    if (pinataConfigured) {
      return {
        online: true,
        mode: 'PINATA',
        pinataConfigured: true,
        strictMode: env.IPFS_STRICT,
      };
    }

    return {
      online: false,
      mode: env.IPFS_STRICT ? 'UNAVAILABLE' : 'FALLBACK',
      pinataConfigured: false,
      strictMode: env.IPFS_STRICT,
    };
  }

  static async uploadBuffer(buffer: Buffer, filename = 'file.bin'): Promise<IpfsAddResult> {
    // 1. Try local IPFS daemon first
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2500);
      const formData = new FormData();
      formData.append('file', new Blob([buffer]), filename);
      const res = await fetch(`${env.IPFS_API_URL}/api/v0/add?pin=true`, {
        method: 'POST',
        body: formData,
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (res.ok) {
        const body = (await res.json()) as { Hash: string; Size: string };
        Logger.info(`[IPFS] Uploaded to local daemon CID: ${body.Hash}`);
        return {
          cid: body.Hash,
          size: parseInt(body.Size, 10) || buffer.length,
          mode: 'DAEMON',
        };
      }
    } catch {
      // Continue to Pinata or dev fallback
    }

    // 2. Try Pinata pinning API when configured
    if (this.hasPinataConfig()) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 8000);
        const formData = new FormData();
        formData.append('file', new Blob([buffer]), filename);
        const res = await fetch('https://api.pinata.cloud/pinning/pinFileToIPFS', {
          method: 'POST',
          headers: this.getPinataAuthHeaders(),
          body: formData,
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (res.ok) {
          const body = (await res.json()) as { IpfsHash: string; PinSize: number };
          Logger.info(`[IPFS Pinata] Pinned content CID: ${body.IpfsHash}`);
          return {
            cid: body.IpfsHash,
            size: body.PinSize || buffer.length,
            mode: 'PINATA',
          };
        }
        Logger.warn(`[IPFS Pinata] Pin request returned HTTP ${res.status}`);
      } catch (err: unknown) {
        Logger.warn('[IPFS Pinata] Upload failed:', err instanceof Error ? err.message : String(err));
      }
    }

    // 3. Reject fallback in strict / production mode (never fake persistence)
    if (env.IPFS_STRICT) {
      throw new AppError(
        'IPFS storage unavailable: neither local IPFS daemon nor Pinata pinning service accepted the upload. Fallback is disabled in strict/production mode.',
        503,
        'IPFS_UNAVAILABLE'
      );
    }

    // 4. Development-only local content-addressed storage with valid CIDv0
    const cid = computeDeterministicCidV0(buffer);
    const filePath = path.join(this.getFallbackStorageDir(), cid);
    fs.writeFileSync(filePath, buffer);
    Logger.warn(`[IPFS DEV FALLBACK] Stored content locally with CIDv0: ${cid} (NOT pinned to live IPFS/Pinata)`);

    return {
      cid,
      size: buffer.length,
      mode: 'FALLBACK',
    };
  }

  static async uploadJSON(data: unknown): Promise<IpfsAddResult> {
    const jsonString = canonicalizeJSON(data);
    const buffer = Buffer.from(jsonString, 'utf8');
    return this.uploadBuffer(buffer, 'metadata.json');
  }

  static async retrieveContent(cid: string): Promise<Buffer> {
    const cleanCid = (cid || '').trim();
    if (!cleanCid) {
      throw new AppError('IPFS CID is required for retrieval', 400, 'INVALID_CID');
    }

    // 1. Try local IPFS daemon API
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 2000);
      const res = await fetch(`${env.IPFS_API_URL}/api/v0/cat?arg=${encodeURIComponent(cleanCid)}`, {
        method: 'POST',
        signal: controller.signal,
      });
      clearTimeout(timeoutId);
      if (res.ok) {
        return Buffer.from(await res.arrayBuffer());
      }
    } catch {
      // Try HTTP gateway fallbacks
    }

    // 2. Try configured local & Pinata gateways if reachable
    const gateways = [`${env.IPFS_GATEWAY_URL}/ipfs/${encodeURIComponent(cleanCid)}`];
    if (this.hasPinataConfig()) {
      gateways.push(`${env.PINATA_GATEWAY_URL}/ipfs/${encodeURIComponent(cleanCid)}`);
    }
    for (const url of gateways) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 2500);
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timeoutId);
        if (res.ok) {
          return Buffer.from(await res.arrayBuffer());
        }
      } catch {
        // Continue recovery attempts
      }
    }

    // 3. Development-only local store recovery
    if (!env.IPFS_STRICT) {
      const filePath = path.join(this.getFallbackStorageDir(), cleanCid);
      if (fs.existsSync(filePath)) {
        return fs.readFileSync(filePath);
      }
    }

    throw new AppError(`Content with IPFS CID '${cleanCid}' could not be retrieved from daemon, gateway, or store`, 502, 'IPFS_RETRIEVAL_FAILED');
  }
}
