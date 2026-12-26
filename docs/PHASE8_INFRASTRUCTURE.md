# Phase 8 — Blockchain & IPFS Infrastructure, Deployment & Limitations

## 1. Architecture & Privacy Boundaries
- **Smart Contract (Single Source of Truth):** `blockchain/contracts/AcademicCertificate.sol` (`Solidity 0.8.24`, OpenZeppelin `AccessControl`, `Pausable`, `ReentrancyGuard`).
  - Note: Root `contracts/AcademicCertificate.sol` is an older diverged copy and should not be deployed.
- **On-Chain Data (Public-Safe):** Stores ONLY `bytes32 canonicalHash`, `string ipfsCid`, `address issuer`, `uint256 issueTimestamp`, `bool isRevoked`, and `string revocationReason`. **No student names, emails, or DOBs are stored on the blockchain.**
- **Off-Chain Storage (IPFS / Pinata):** Canonical metadata JSON currently includes student identity fields. Before pinning to a **public** IPFS/Pinata network in production, encrypt metadata payloads (AES-256-GCM) or restrict to a private IPFS cluster/gateway.

## 2. Mode Separation (Development vs. Production)

| Variable | Dev Default (`NODE_ENV=development`) | Strict / Production (`NODE_ENV=production` or `*_STRICT=true`) |
| :--- | :--- | :--- |
| `BLOCKCHAIN_STRICT` | `false` (explicit `SIMULATED_DEV` warnings) | `true` — throws `503 BLOCKCHAIN_UNAVAILABLE` if RPC/contract unreachable |
| `IPFS_STRICT` | `false` (explicit `FALLBACK` local CIDv0 store) | `true` — throws `503 IPFS_UNAVAILABLE` if daemon & Pinata both fail |
| `BLOCKCHAIN_EXPECTED_CHAIN_ID` | unset | e.g., `1337` (Ganache) or `31337` (Hardhat); mismatches fail initialization |
| `BLOCKCHAIN_PRIVATE_KEY` / `PRIVATE_KEY` | Hardhat #0 dev key | **Required** via secret manager; never commit or embed |
| `PINATA_JWT` (or `PINATA_API_KEY` + `PINATA_SECRET_KEY`) | optional | Required if no local Kubo IPFS daemon is running |

## 3. Defects Fixed in Phase 8
1. **`BlockchainService` singleton & race fix:** Replaced disconnected per-service instances with `BlockchainService.getInstance()` and awaited `ensureInitialized()`.
2. **Chain ID, bytecode & role verification:** Probes RPC chain ID, validates `provider.getCode(address) !== '0x'`, checks `ISSUER_ROLE` / `REVOKER_ROLE` via `hasRole`, and tracks `mode: 'LIVE_EVM' | 'SIMULATED_DEV'`.
3. **Revocation tx logging:** Passes `certificateId` and `action: 'REVOKE'` to `BlockchainTxRepository`.
4. **No silent swallowing in strict mode:** `CertificateService` throws on blockchain failure when `BLOCKCHAIN_STRICT=true`.
5. **CIDv0 double-prefix bug fixed:** `computeDeterministicCidV0` no longer prepends an extra `Qm` (`QmQm...` → valid 46-char Base58BTC CIDv0).
6. **Pinata support & gateway recovery:** `IpfsService` tries local daemon → Pinata API → gateway recovery, refusing local fallback when `IPFS_STRICT=true`.
7. **Serverless mock removed:** `api/index.ts` now returns `503 BACKEND_REQUIRED` instead of accepting any login password and returning fake `AUTHENTIC` results.
8. **Env var alignment:** Reads both `BLOCKCHAIN_PRIVATE_KEY` and `PRIVATE_KEY`.

## 4. Local Deployment Steps (Live Hardhat / Ganache)
```bash
# 1. Start local EVM node (Terminal 1)
cd blockchain && npx hardhat node

# 2. Deploy AcademicCertificate (Terminal 2)
cd blockchain && npx hardhat run scripts/deploy.ts --network localhost

# 3. Update .env with printed CONTRACT_ADDRESS, RPC URL, expected chain ID, and set strict flags:
# BLOCKCHAIN_RPC_URL=http://127.0.0.1:8545
# BLOCKCHAIN_EXPECTED_CHAIN_ID=31337
# CONTRACT_ADDRESS=0x...
# BLOCKCHAIN_STRICT=true
```
For local IPFS (Kubo): run `ipfs daemon` (`127.0.0.1:5001` API, `127.0.0.1:8080` gateway), or configure `PINATA_JWT` and set `IPFS_STRICT=true`.

## 5. Known Limitations
- In this workspace environment, no persistent Ganache/Kubo daemon or Pinata credentials are pre-configured; live EVM transactions are verified against an ephemeral Hardhat test chain in automated tests.
- Public IPFS pinning should encrypt student PII before pinning in regulated production deployments.
