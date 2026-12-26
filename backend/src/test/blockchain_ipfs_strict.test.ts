import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import { BlockchainService } from '../services/BlockchainService.js';
import { IpfsService, computeDeterministicCidV0, isValidCid } from '../services/ipfs.service.js';
import { env } from '../config/env.js';
import { HealthService } from '../services/health.service.js';

test('Phase 8 - CIDv0 spec fix, singleton state, and strict mode fail-closed behavior', async (t) => {
  await t.test('computeDeterministicCidV0 produces valid 46-char CIDv0 without double Qm prefix', () => {
    const payload = Buffer.from('{"credential":"certtrust-test"}', 'utf8');
    const cid1 = computeDeterministicCidV0(payload);
    const cid2 = computeDeterministicCidV0(payload);
    assert.equal(cid1, cid2);
    assert.equal(cid1.length, 46, `Expected 46-char CIDv0, got ${cid1.length} (${cid1})`);
    assert.ok(cid1.startsWith('Qm'));
    assert.equal(cid1.startsWith('QmQm'), false, 'Double Qm prefix bug must not reappear');
    assert.equal(isValidCid(cid1), true);
    assert.equal(isValidCid('QmQmDoublePrefixInvalid123'), false);
  });

  await t.test('BlockchainService.getInstance returns a single shared instance', () => {
    const a = BlockchainService.getInstance();
    const b = BlockchainService.getInstance();
    assert.strictEqual(a, b);
  });

  await t.test('BlockchainService strict mode throws 503 BLOCKCHAIN_UNAVAILABLE when node unreachable', async () => {
    const strictBc = new BlockchainService({
      rpcUrl: 'http://127.0.0.1:59999',
      contractAddress: '0x0000000000000000000000000000000000000001',
      strictMode: true,
    });
    const health = await strictBc.checkNodeHealth();
    assert.equal(health.isConnected, false);
    assert.equal(health.mode, 'UNAVAILABLE');
    assert.equal(health.strictMode, true);

    const hash = crypto.createHash('sha256').update('test-strict').digest('hex');
    await assert.rejects(
      () => strictBc.issueCertificateOnChain(hash, computeDeterministicCidV0(Buffer.from('x'))),
      /BLOCKCHAIN_UNAVAILABLE|Simulated fallback is disabled/i
    );
    await assert.rejects(
      () => strictBc.verifyCertificateOnChain(hash),
      /BLOCKCHAIN_UNAVAILABLE|Simulated fallback is disabled/i
    );
  });

  await t.test('BlockchainService dev mode clearly reports SIMULATED_DEV rather than claiming LIVE_EVM', async () => {
    const devBc = new BlockchainService({
      rpcUrl: 'http://127.0.0.1:59998',
      strictMode: false,
    });
    const hash = crypto.createHash('sha256').update('dev-sim-test').digest('hex');
    const cid = computeDeterministicCidV0(Buffer.from('dev-payload'));
    const issued = await devBc.issueCertificateOnChain(hash, cid);
    assert.equal(issued.mode, 'SIMULATED_DEV');

    const verified = await devBc.verifyCertificateOnChain(hash);
    assert.equal(verified.mode, 'SIMULATED_DEV');
    assert.equal(verified.isValid, true);
    assert.equal(verified.ipfsCid, cid);
  });

  await t.test('IpfsService strict mode throws 503 IPFS_UNAVAILABLE when daemon & Pinata unavailable', async () => {
    const prevStrict = env.IPFS_STRICT;
    const prevApi = env.IPFS_API_URL;
    const prevJwt = env.PINATA_JWT;
    const prevKey = env.PINATA_API_KEY;
    try {
      env.IPFS_STRICT = true;
      env.IPFS_API_URL = 'http://127.0.0.1:59997';
      env.PINATA_JWT = '';
      env.PINATA_API_KEY = '';

      const health = await IpfsService.checkNodeHealth();
      assert.equal(health.online, false);
      assert.equal(health.mode, 'UNAVAILABLE');

      await assert.rejects(
        () => IpfsService.uploadBuffer(Buffer.from('strict-ipfs-test')),
        /IPFS_UNAVAILABLE|Fallback is disabled/i
      );
    } finally {
      env.IPFS_STRICT = prevStrict;
      env.IPFS_API_URL = prevApi;
      env.PINATA_JWT = prevJwt;
      env.PINATA_API_KEY = prevKey;
    }
  });

  await t.test('HealthService exposes honest blockchain and ipfs status blocks', async () => {
    const health = await HealthService.checkHealth();
    assert.ok(health.blockchain);
    assert.ok(['LIVE_EVM', 'SIMULATED_DEV', 'UNAVAILABLE'].includes(health.blockchain.mode));
    assert.ok(health.ipfs);
    assert.ok(['DAEMON', 'PINATA', 'FALLBACK', 'UNAVAILABLE'].includes(health.ipfs.mode));
  });
});
