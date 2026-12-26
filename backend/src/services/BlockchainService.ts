import { ethers } from 'ethers';
import { env } from '../config/env.js';
import { Logger as logger } from '../utils/logger.js';
import { AppError } from '../errors/AppError.js';
import { BlockchainTxRepository } from '../repositories/BlockchainTxRepository.js';

export const ACADEMIC_CERTIFICATE_ABI = [
  'function ISSUER_ROLE() external view returns (bytes32)',
  'function REVOKER_ROLE() external view returns (bytes32)',
  'function hasRole(bytes32 role, address account) external view returns (bool)',
  'function issueCertificate(bytes32 canonicalHash, string calldata ipfsCid) external',
  'function batchIssueCertificates(bytes32[] calldata canonicalHashes, string[] calldata ipfsCids) external',
  'function revokeCertificate(bytes32 canonicalHash, string calldata reason) external',
  'function batchRevokeCertificates(bytes32[] calldata canonicalHashes, string[] calldata reasons) external',
  'function verifyCertificate(bytes32 canonicalHash) external view returns (bool isValid, bool isRevoked, string memory ipfsCid, address issuer, uint256 issueTimestamp)',
  'function getCertificate(bytes32 canonicalHash) external view returns (tuple(bytes32 canonicalHash, string ipfsCid, address issuer, uint256 issueTimestamp, bool isRevoked, string revocationReason))',
  'function totalCertificatesCount() external view returns (uint256)',
  'event CertificateIssued(bytes32 indexed canonicalHash, string ipfsCid, address indexed issuer, uint256 timestamp)',
  'event CertificateRevoked(bytes32 indexed canonicalHash, address indexed revoker, string reason, uint256 timestamp)',
];

export interface OnChainVerificationResult {
  isValid: boolean;
  isRevoked: boolean;
  ipfsCid: string;
  issuer: string;
  issueTimestamp: number;
  mode: 'LIVE_EVM' | 'SIMULATED_DEV';
  chainId?: number;
}

export interface OnChainTxResult {
  txHash: string;
  blockNumber: number;
  gasUsed: string;
  effectiveGasPrice: string;
  status: 'CONFIRMED' | 'FAILED';
  mode: 'LIVE_EVM' | 'SIMULATED_DEV';
  chainId?: number;
}

export interface BlockchainHealthStatus {
  isConnected: boolean;
  mode: 'LIVE_EVM' | 'SIMULATED_DEV' | 'UNAVAILABLE';
  rpcUrl: string;
  chainId?: number;
  contractDeployed: boolean;
  hasIssuerRole?: boolean;
  hasRevokerRole?: boolean;
  walletAddress?: string;
  contractAddress: string;
  strictMode: boolean;
  reason?: string;
}

export interface BlockchainConfigOverride {
  rpcUrl?: string;
  privateKey?: string;
  contractAddress?: string;
  expectedChainId?: number;
  strictMode?: boolean;
}

export class BlockchainService {
  private static sharedInstance: BlockchainService | null = null;

  private provider: ethers.JsonRpcProvider | null = null;
  private wallet: ethers.Wallet | null = null;
  private contract: ethers.Contract | null = null;
  private txRepository: BlockchainTxRepository;
  private isConnectedNode = false;
  private contractDeployed = false;
  private chainId: number | undefined;
  private hasIssuerRole: boolean | undefined;
  private hasRevokerRole: boolean | undefined;
  private initError: string | undefined;
  private initPromise: Promise<void>;

  private readonly rpcUrl: string;
  private readonly privateKey: string;
  private readonly contractAddress: string;
  private readonly expectedChainId: number | undefined;
  private readonly strictMode: boolean;

  // Development-only in-memory fallback state (NEVER used when strictMode / production is enabled)
  private localMockState = new Map<
    string,
    {
      canonicalHash: string;
      ipfsCid: string;
      issuer: string;
      issueTimestamp: number;
      isRevoked: boolean;
      revocationReason: string;
    }
  >();

  static getInstance(): BlockchainService {
    if (!BlockchainService.sharedInstance) {
      BlockchainService.sharedInstance = new BlockchainService();
    }
    return BlockchainService.sharedInstance;
  }

  constructor(override?: BlockchainConfigOverride) {
    this.txRepository = new BlockchainTxRepository();
    this.rpcUrl = override?.rpcUrl ?? env.BLOCKCHAIN_RPC_URL;
    this.privateKey = override?.privateKey ?? env.BLOCKCHAIN_PRIVATE_KEY;
    this.contractAddress = override?.contractAddress ?? env.CONTRACT_ADDRESS;
    this.expectedChainId = override?.expectedChainId ?? env.BLOCKCHAIN_EXPECTED_CHAIN_ID;
    this.strictMode = override?.strictMode ?? env.BLOCKCHAIN_STRICT;
    this.initPromise = this.initializeEthers();
  }

  private isLiveContractReady(): boolean {
    return Boolean(this.isConnectedNode && this.contractDeployed && this.contract);
  }

  private assertFallbackAllowed(operation: string): void {
    if (this.strictMode) {
      throw new AppError(
        `Blockchain unavailable for ${operation}: ${this.initError || 'Live EVM node or deployed contract not connected'}. Simulated fallback is disabled in strict/production mode.`,
        503,
        'BLOCKCHAIN_UNAVAILABLE'
      );
    }
  }

  public async ensureInitialized(): Promise<void> {
    await this.initPromise;
  }

  private async initializeEthers(): Promise<void> {
    try {
      this.provider = new ethers.JsonRpcProvider(this.rpcUrl);
      const networkPromise = this.provider.getNetwork();
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('RPC Connection Timeout')), 2000)
      );

      const network = await Promise.race([networkPromise, timeoutPromise]);
      this.chainId = Number(network.chainId);

      if (this.expectedChainId !== undefined && this.chainId !== this.expectedChainId) {
        throw new Error(`Chain ID mismatch: expected ${this.expectedChainId}, connected to ${this.chainId}`);
      }

      if (!this.privateKey) {
        throw new Error('BLOCKCHAIN_PRIVATE_KEY / PRIVATE_KEY is not configured');
      }

      this.wallet = new ethers.Wallet(this.privateKey, this.provider);

      if (
        !this.contractAddress ||
        this.contractAddress === '0x0000000000000000000000000000000000000000'
      ) {
        this.isConnectedNode = true;
        this.contractDeployed = false;
        this.initError = 'CONTRACT_ADDRESS is not set to a deployed contract';
        logger.warn(`[BlockchainService] Connected to EVM RPC (chainId ${this.chainId}) but ${this.initError}.`);
        return;
      }

      const code = await this.provider.getCode(this.contractAddress);
      if (!code || code === '0x') {
        this.isConnectedNode = true;
        this.contractDeployed = false;
        this.initError = `No contract bytecode found at ${this.contractAddress}`;
        logger.warn(`[BlockchainService] ${this.initError}`);
        return;
      }

      this.contract = new ethers.Contract(this.contractAddress, ACADEMIC_CERTIFICATE_ABI, this.wallet);
      this.isConnectedNode = true;
      this.contractDeployed = true;

      try {
        const issuerRole = await this.contract.ISSUER_ROLE();
        const revokerRole = await this.contract.REVOKER_ROLE();
        this.hasIssuerRole = await this.contract.hasRole(issuerRole, this.wallet.address);
        this.hasRevokerRole = await this.contract.hasRole(revokerRole, this.wallet.address);
      } catch {
        // Role introspection optional on minimal test mocks
      }

      this.initError = undefined;
      logger.info(
        `[BlockchainService] Connected to live EVM node (${this.rpcUrl}, chainId=${this.chainId}, contract=${this.contractAddress}, issuerRole=${String(this.hasIssuerRole)})`
      );
    } catch (err: unknown) {
      this.isConnectedNode = false;
      this.contractDeployed = false;
      this.contract = null;
      this.initError = err instanceof Error ? err.message : String(err);
      if (this.strictMode) {
        logger.error(`[BlockchainService] Live EVM node unreachable in strict mode: ${this.initError}`);
      } else {
        logger.warn(
          `[BlockchainService] EVM Node not reachable at ${this.rpcUrl} (${this.initError}). Operating in LOCAL DEV simulated fallback.`
        );
      }
    }
  }

  public async checkNodeHealth(): Promise<BlockchainHealthStatus> {
    await this.ensureInitialized();
    const live = this.isLiveContractReady();
    return {
      isConnected: live,
      mode: live ? 'LIVE_EVM' : this.strictMode ? 'UNAVAILABLE' : 'SIMULATED_DEV',
      rpcUrl: this.rpcUrl,
      chainId: this.chainId,
      contractDeployed: this.contractDeployed,
      hasIssuerRole: this.hasIssuerRole,
      hasRevokerRole: this.hasRevokerRole,
      walletAddress: this.wallet ? this.wallet.address : undefined,
      contractAddress: this.contractAddress,
      strictMode: this.strictMode,
      reason: live ? undefined : this.initError,
    };
  }

  private formatBytes32(sha256Hex: string): string {
    const cleanHex = sha256Hex.startsWith('0x') ? sha256Hex.slice(2) : sha256Hex;
    if (!/^[a-fA-F0-9]{64}$/.test(cleanHex)) {
      throw new AppError('Canonical hash must be a valid 64-character hex string', 400, 'INVALID_HASH');
    }
    return `0x${cleanHex.toLowerCase()}`;
  }

  public async issueCertificateOnChain(
    canonicalHash: string,
    ipfsCid: string,
    certificateId?: string
  ): Promise<OnChainTxResult> {
    await this.ensureInitialized();
    const bytes32Hash = this.formatBytes32(canonicalHash);

    if (this.isLiveContractReady() && this.contract) {
      try {
        const tx = await this.contract.issueCertificate(bytes32Hash, ipfsCid);
        const receipt = await tx.wait();
        if (!receipt || receipt.status !== 1) {
          throw new Error('Transaction mined with failed status');
        }

        const result: OnChainTxResult = {
          txHash: receipt.hash,
          blockNumber: receipt.blockNumber,
          gasUsed: receipt.gasUsed.toString(),
          effectiveGasPrice: (receipt.gasPrice || 0n).toString(),
          status: 'CONFIRMED',
          mode: 'LIVE_EVM',
          chainId: this.chainId,
        };

        if (certificateId) {
          await this.txRepository.create({
            certificate_id: certificateId,
            tx_hash: result.txHash,
            action: 'ISSUE',
            block_number: result.blockNumber,
            from_address: this.wallet?.address || '',
            contract_address: this.contractAddress,
            status: result.status,
            gas_used: result.gasUsed,
          });
        }
        return result;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error(`[BlockchainService] Real on-chain issuance failed: ${message}`);
        throw new AppError(`On-chain issuance failed: ${message}`, 500, 'BLOCKCHAIN_TRANSACTION_FAILED');
      }
    }

    this.assertFallbackAllowed('issueCertificate');

    // Explicit development-only simulated state fallback
    if (this.localMockState.has(bytes32Hash)) {
      throw new AppError('Certificate hash already exists on simulated dev chain state', 400, 'CERTIFICATE_ALREADY_EXISTS');
    }

    this.localMockState.set(bytes32Hash, {
      canonicalHash: bytes32Hash,
      ipfsCid,
      issuer: '0x0000000000000000000000000000000000000001',
      issueTimestamp: Math.floor(Date.now() / 1000),
      isRevoked: false,
      revocationReason: '',
    });

    const mockTxHash = `0x${Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}`;
    const result: OnChainTxResult = {
      txHash: mockTxHash,
      blockNumber: 1000 + this.localMockState.size,
      gasUsed: '45000',
      effectiveGasPrice: '1000000000',
      status: 'CONFIRMED',
      mode: 'SIMULATED_DEV',
    };

    if (certificateId) {
      await this.txRepository.create({
        certificate_id: certificateId,
        tx_hash: result.txHash,
        action: 'ISSUE',
        block_number: result.blockNumber,
        from_address: '0x0000000000000000000000000000000000000001',
        contract_address: this.contractAddress,
        status: result.status,
        gas_used: result.gasUsed,
      });
    }

    logger.warn(`[BlockchainService SIMULATED_DEV] Issued on in-memory dev state (NOT live EVM): ${mockTxHash}`);
    return result;
  }

  public async revokeCertificateOnChain(
    canonicalHash: string,
    reason: string,
    certificateId?: string
  ): Promise<OnChainTxResult> {
    await this.ensureInitialized();
    const bytes32Hash = this.formatBytes32(canonicalHash);

    if (this.isLiveContractReady() && this.contract) {
      try {
        const tx = await this.contract.revokeCertificate(bytes32Hash, reason);
        const receipt = await tx.wait();
        if (!receipt || receipt.status !== 1) {
          throw new Error('Revocation transaction mined with failed status');
        }

        const result: OnChainTxResult = {
          txHash: receipt.hash,
          blockNumber: receipt.blockNumber,
          gasUsed: receipt.gasUsed.toString(),
          effectiveGasPrice: (receipt.gasPrice || 0n).toString(),
          status: 'CONFIRMED',
          mode: 'LIVE_EVM',
          chainId: this.chainId,
        };

        if (certificateId) {
          await this.txRepository.create({
            certificate_id: certificateId,
            tx_hash: result.txHash,
            action: 'REVOKE',
            block_number: result.blockNumber,
            from_address: this.wallet?.address || '',
            contract_address: this.contractAddress,
            status: 'REVOKED',
            gas_used: result.gasUsed,
          });
        }
        return result;
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        throw new AppError(`On-chain revocation failed: ${message}`, 500, 'BLOCKCHAIN_REVOCATION_FAILED');
      }
    }

    this.assertFallbackAllowed('revokeCertificate');

    const record = this.localMockState.get(bytes32Hash);
    if (!record) {
      throw new AppError('Certificate not found on simulated dev chain state', 404, 'CERTIFICATE_NOT_FOUND');
    }
    if (record.isRevoked) {
      throw new AppError('Certificate is already revoked on simulated dev chain state', 400, 'CERTIFICATE_ALREADY_REVOKED');
    }

    record.isRevoked = true;
    record.revocationReason = reason;

    const mockTxHash = `0x${Array.from({ length: 64 }, () => Math.floor(Math.random() * 16).toString(16)).join('')}`;
    const result: OnChainTxResult = {
      txHash: mockTxHash,
      blockNumber: 1000 + this.localMockState.size + 1,
      gasUsed: '32000',
      effectiveGasPrice: '1000000000',
      status: 'CONFIRMED',
      mode: 'SIMULATED_DEV',
    };

    if (certificateId) {
      await this.txRepository.create({
        certificate_id: certificateId,
        tx_hash: result.txHash,
        action: 'REVOKE',
        block_number: result.blockNumber,
        from_address: '0x0000000000000000000000000000000000000001',
        contract_address: this.contractAddress,
        status: 'REVOKED',
        gas_used: result.gasUsed,
      });
    }

    return result;
  }

  public async verifyCertificateOnChain(canonicalHash: string): Promise<OnChainVerificationResult> {
    await this.ensureInitialized();
    const bytes32Hash = this.formatBytes32(canonicalHash);

    if (this.isLiveContractReady() && this.contract) {
      try {
        const [isValid, isRevoked, ipfsCid, issuer, issueTimestamp] = await this.contract.verifyCertificate(bytes32Hash);
        return {
          isValid,
          isRevoked,
          ipfsCid,
          issuer,
          issueTimestamp: Number(issueTimestamp),
          mode: 'LIVE_EVM',
          chainId: this.chainId,
        };
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : String(err);
        logger.error(`[BlockchainService] Real on-chain verification failed: ${message}`);
        throw new AppError(`On-chain verification error: ${message}`, 500, 'BLOCKCHAIN_VERIFICATION_FAILED');
      }
    }

    this.assertFallbackAllowed('verifyCertificate');

    const record = this.localMockState.get(bytes32Hash);
    if (!record) {
      return {
        isValid: false,
        isRevoked: false,
        ipfsCid: '',
        issuer: '0x0000000000000000000000000000000000000000',
        issueTimestamp: 0,
        mode: 'SIMULATED_DEV',
      };
    }

    return {
      isValid: !record.isRevoked,
      isRevoked: record.isRevoked,
      ipfsCid: record.ipfsCid,
      issuer: record.issuer,
      issueTimestamp: record.issueTimestamp,
      mode: 'SIMULATED_DEV',
    };
  }
}
