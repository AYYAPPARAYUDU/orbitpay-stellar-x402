import test from 'node:test';
import assert from 'node:assert/strict';

import {
  crc16XModem,
  decodeEd25519PublicKey,
  decodeEd25519SecretSeed,
  encodeEd25519PublicKey,
  encodeEd25519SecretSeed,
  isValidEd25519PublicKey,
  isValidEd25519SecretSeed,
  shortenAddress
} from '../src/strkey.mjs';
import {
  generateTestnetKeypair,
  importSecretSeedAsCryptoKey,
  signDigestWithCryptoKey,
  verifySignatureWithPublicKey
} from '../src/keypair.mjs';
import {
  BASE_FEE_STROOPS,
  buildSignedPaymentEnvelope,
  buildX402Quote,
  base64ToBytes,
  stroopsToXlm,
  verifySpendingPolicy,
  xlmToStroops
} from '../src/x402.mjs';
import {
  HORIZON_TESTNET_URL,
  fetchTestnetAccount,
  fundWithFriendbot,
  parseHorizonAccount,
  parseHorizonTransactions
} from '../src/horizon.mjs';

test('Stellar StrKey CRC16-XModem encodes, decodes, and rejects tampered keys', () => {
  const rawPub = new Uint8Array(32);
  for (let i = 0; i < 32; i += 1) rawPub[i] = i + 1;

  const gAddr = encodeEd25519PublicKey(rawPub);
  assert.equal(gAddr.length, 56);
  assert.ok(gAddr.startsWith('G'));
  assert.equal(isValidEd25519PublicKey(gAddr), true);
  assert.deepEqual(decodeEd25519PublicKey(gAddr), rawPub);

  const sSeed = encodeEd25519SecretSeed(rawPub);
  assert.equal(sSeed.length, 56);
  assert.ok(sSeed.startsWith('S'));
  assert.equal(isValidEd25519SecretSeed(sSeed), true);
  assert.deepEqual(decodeEd25519SecretSeed(sSeed), rawPub);

  // Tamper one character -> CRC16 checksum must reject
  const lastChar = gAddr.at(-1) === 'A' ? 'B' : 'A';
  const tampered = gAddr.slice(0, -1) + lastChar;
  assert.equal(isValidEd25519PublicKey(tampered), false);
  assert.equal(isValidEd25519PublicKey(gAddr.toLowerCase()), false);
  assert.equal(isValidEd25519PublicKey(sSeed), false);

  // Known Stellar SEP-0023 / Horizon example G... vector
  assert.equal(
    isValidEd25519PublicKey(
      'GBBM6BKZPEHWYO3E3YKREDPQXMS4VK35YLNU7NFBRI26RAN7GI5POFBB'
    ),
    true
  );
  assert.equal(
    crc16XModem(new TextEncoder().encode('123456789')),
    0x31c3
  );
  assert.equal(shortenAddress(gAddr, 4, 4).includes('...'), true);
});

test('WebCrypto Ed25519 generates valid Testnet keypairs and verifies signatures', async () => {
  const kp = await generateTestnetKeypair();
  assert.equal(isValidEd25519PublicKey(kp.publicKey), true);
  assert.equal(isValidEd25519SecretSeed(kp.secretSeed), true);
  assert.equal(kp.network, 'TESTNET_EPHEMERAL');

  const digest = new Uint8Array(32).fill(0x42);
  const sig = await signDigestWithCryptoKey(kp.cryptoKeyPair.privateKey, digest);
  assert.equal(sig.length, 64);

  const verified = await verifySignatureWithPublicKey(kp.publicKey, digest, sig);
  assert.equal(verified, true);

  // Importing S... seed back into WebCrypto produces identical signature
  const reimportedKey = await importSecretSeedAsCryptoKey(kp.secretSeed);
  const sig2 = await signDigestWithCryptoKey(reimportedKey, digest);
  assert.deepEqual(sig2, sig);
});

test('x402 quote builder and exact BigInt stroops arithmetic', async () => {
  assert.equal(xlmToStroops('1.25'), 12_500_000n);
  assert.equal(xlmToStroops('0.00001'), 100n);
  assert.equal(stroopsToXlm(100), '0.00001');
  assert.equal(stroopsToXlm(10_000_000n), '1');
  assert.throws(() => xlmToStroops('1.12345678'));

  const payer = await generateTestnetKeypair();
  const dest = await generateTestnetKeypair();
  const nowMs = 1_797_300_000_000;

  const quote = buildX402Quote({
    resource: '/api/v1/ai-inference',
    amountXlm: '1.25',
    payTo: dest.publicKey,
    payer: payer.publicKey,
    memo: 'x402:orbit-call',
    ttlSeconds: 120,
    nowMs
  });

  assert.equal(quote.x402Version, 1);
  assert.equal(quote.scheme, 'stellar-testnet-x402');
  assert.equal(quote.network, 'stellar:testnet');
  assert.equal(quote.amountStroops, '12500000');
  assert.equal(quote.maxFeeStroops, BASE_FEE_STROOPS);
  assert.equal(quote.maxFeeXlm, '0.00001');
  assert.equal(
    Date.parse(quote.expiresAt) - Date.parse(quote.createdAt),
    120_000
  );
});

test('Spending guardrail verifier enforces caps, allowlist, TTL, memo, and self-pay', async () => {
  const payer = await generateTestnetKeypair();
  const peer = await generateTestnetKeypair();
  const unlisted = await generateTestnetKeypair();
  const nowMs = 1_797_300_000_000;

  const policy = {
    maxPerCallXlm: '5',
    dailyBudgetXlm: '10',
    maxFeeStroops: 500,
    allowlist: [peer.publicKey],
    requireAllowlist: true,
    blockSelfPay: true
  };

  // Valid call
  const okQuote = buildX402Quote({
    amountXlm: '2.5',
    payTo: peer.publicKey,
    payer: payer.publicKey,
    memo: 'x402:ok',
    nowMs
  });
  const okRes = verifySpendingPolicy(okQuote, policy, {
    spentTodayStroops: xlmToStroops('3').toString(),
    nowMs: nowMs + 10_000
  });
  assert.equal(okRes.allowed, true);
  assert.equal(okRes.decision, 'ALLOW');
  assert.equal(okRes.remainingDailyXlm, '4.5');

  // Exceeds per-call cap
  const overCall = buildX402Quote({
    amountXlm: '6',
    payTo: peer.publicKey,
    payer: payer.publicKey,
    nowMs
  });
  const overCallRes = verifySpendingPolicy(overCall, policy, { nowMs });
  assert.equal(overCallRes.allowed, false);
  assert.ok(overCallRes.summary.includes('per_call_cap'));

  // Unlisted recipient blocked
  const unlistedQuote = buildX402Quote({
    amountXlm: '1',
    payTo: unlisted.publicKey,
    payer: payer.publicKey,
    nowMs
  });
  const unlistedRes = verifySpendingPolicy(unlistedQuote, policy, { nowMs });
  assert.equal(unlistedRes.allowed, false);
  assert.ok(unlistedRes.summary.includes('allowlist'));

  // Self-pay + oversized memo (> 28 UTF-8 bytes) + expired
  const badQuote = buildX402Quote({
    amountXlm: '1',
    payTo: payer.publicKey,
    payer: payer.publicKey,
    memo: 'this-memo-exceeds-twenty-eight-bytes-easily',
    ttlSeconds: 10,
    nowMs
  });
  const badRes = verifySpendingPolicy(badQuote, policy, {
    nowMs: nowMs + 20_000
  });
  assert.equal(badRes.allowed, false);
  assert.ok(badRes.summary.includes('payer_guard'));
  assert.ok(badRes.summary.includes('ttl_expiry'));
  assert.ok(badRes.summary.includes('memo_bytes'));
});

test('Pure-ESM Stellar XDR TransactionEnvelope builder signs valid Testnet envelopes', async () => {
  const payer = await generateTestnetKeypair();
  const dest = await generateTestnetKeypair();

  const signed = await buildSignedPaymentEnvelope({
    sourcePublicKey: payer.publicKey,
    destinationPublicKey: dest.publicKey,
    sequenceNumber: '123456789',
    amountStroops: '15000000',
    feeStroops: 100,
    memoText: 'x402:test',
    signDigest: (digest) =>
      signDigestWithCryptoKey(payer.cryptoKeyPair.privateKey, digest)
  });

  assert.equal(signed.txHashHex.length, 64);
  assert.equal(signed.signatureHex.length, 128);
  assert.equal(signed.feeXlm, '0.00001');

  const envBytes = base64ToBytes(signed.signedEnvelopeBase64);
  // First 4 bytes must be ENVELOPE_TYPE_TX (int32 = 2)
  const envType = new DataView(envBytes.buffer, envBytes.byteOffset, 4).getInt32(
    0,
    false
  );
  assert.equal(envType, 2);

  // Verify the signature directly against the computed Stellar txHashBytes
  const sigBytes = new Uint8Array(
    signed.signatureHex.match(/.{2}/g).map((h) => Number.parseInt(h, 16))
  );
  const sigOk = await verifySignatureWithPublicKey(
    payer.publicKey,
    signed.txHashBytes,
    sigBytes
  );
  assert.equal(sigOk, true);
});

test('Horizon account and transaction parsers handle live shapes and 404 unfunded accounts', async () => {
  const samplePub =
    'GBBM6BKZPEHWYO3E3YKREDPQXMS4VK35YLNU7NFBRI26RAN7GI5POFBB';

  const acct = parseHorizonAccount({
    account_id: samplePub,
    sequence: '9876543210',
    subentry_count: 1,
    last_modified_ledger: 421005,
    balances: [
      { asset_type: 'native', balance: '9999.9999800' },
      {
        asset_type: 'credit_alphanum4',
        asset_code: 'USDC',
        asset_issuer: samplePub,
        balance: '250.0000000',
        limit: '10000.0000000'
      }
    ]
  });

  assert.equal(acct.exists, true);
  assert.equal(acct.nextSequence, '9876543211');
  assert.equal(acct.xlmBalance, '9999.9999800');
  assert.equal(acct.balances.length, 2);
  assert.equal(acct.balances[1].assetCode, 'USDC');

  const txs = parseHorizonTransactions({
    _embedded: {
      records: [
        {
          id: 'tx-1',
          hash: 'a'.repeat(64),
          ledger: 421005,
          created_at: '2026-12-11T10:00:00Z',
          successful: true,
          fee_charged: '100',
          max_fee: '100',
          operation_count: 1,
          memo_type: 'text',
          memo: 'x402:orbit-call',
          source_account: samplePub
        }
      ]
    }
  });

  assert.equal(txs.length, 1);
  assert.equal(txs[0].feeChargedStroops, 100);
  assert.equal(txs[0].feeChargedXlm, '0.00001');
  assert.equal(txs[0].successful, true);

  // Mocked 404 unfunded account
  const unfunded = await fetchTestnetAccount(samplePub, async () => ({
    status: 404,
    ok: false
  }));
  assert.equal(unfunded.exists, false);
  assert.equal(unfunded.xlmBalance, '0');

  // Mocked Friendbot funding response
  const funded = await fundWithFriendbot(samplePub, async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      hash: 'b'.repeat(64),
      ledger: 421010,
      successful: true,
      fee_charged: 100
    })
  }));
  assert.equal(funded.funded, true);
  assert.equal(funded.ledger, 421010);
});

test('Live Stellar Testnet Horizon connectivity probe (non-blocking if offline)', async () => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`${HORIZON_TESTNET_URL}/`, {
      signal: controller.signal
    });
    if (res.ok) {
      const root = await res.json();
      assert.equal(root.network_passphrase, 'Test SDF Network ; September 2015');
    }
  } catch {
    // Offline or CI sandbox without outbound internet — skip cleanly without failing unit suite
  } finally {
    clearTimeout(timer);
  }
});
