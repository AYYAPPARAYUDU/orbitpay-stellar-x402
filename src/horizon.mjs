/**
 * Real Stellar Testnet Horizon & Friendbot REST Client + Response Parsers.
 * Zero paid API keys, zero custody, 100% public Stellar Testnet endpoints.
 */

import { isValidEd25519PublicKey } from './strkey.mjs';
import { stroopsToXlm } from './x402.mjs';

export const HORIZON_TESTNET_URL = 'https://horizon-testnet.stellar.org';
export const FRIENDBOT_TESTNET_URL = 'https://friendbot.stellar.org';
export const STELLAR_EXPERT_TESTNET_TX = 'https://stellar.expert/explorer/testnet/tx';
export const STELLAR_EXPERT_TESTNET_ACCT =
  'https://stellar.expert/explorer/testnet/account';

/**
 * Parses a Stellar Horizon `/accounts/{id}` JSON payload into a normalized summary.
 */
export function parseHorizonAccount(accountJson) {
  if (!accountJson || typeof accountJson !== 'object') {
    throw new Error('Invalid Horizon account payload');
  }

  const rawBalances = Array.isArray(accountJson.balances)
    ? accountJson.balances
    : [];

  const balances = rawBalances.map((b) => ({
    assetType: b.asset_type || 'unknown',
    assetCode: b.asset_type === 'native' ? 'XLM' : b.asset_code || 'UNKNOWN',
    assetIssuer: b.asset_type === 'native' ? null : b.asset_issuer || null,
    balance: String(b.balance ?? '0'),
    limit: b.limit ? String(b.limit) : null
  }));

  const native = balances.find((b) => b.assetType === 'native');

  return {
    exists: true,
    accountId: accountJson.account_id || accountJson.id || '',
    sequence: String(accountJson.sequence ?? '0'),
    nextSequence: (BigInt(accountJson.sequence ?? 0) + 1n).toString(),
    subentryCount: Number(accountJson.subentry_count ?? 0),
    lastModifiedLedger: Number(accountJson.last_modified_ledger ?? 0),
    xlmBalance: native ? native.balance : '0',
    balances
  };
}

/**
 * Parses a Stellar Horizon `/accounts/{id}/transactions` payload into clean records.
 */
export function parseHorizonTransactions(txResponseJson) {
  const records = txResponseJson?._embedded?.records;
  if (!Array.isArray(records)) {
    return [];
  }

  return records.map((tx) => {
    const feeChargedStroops = Number(tx.fee_charged ?? 0);
    return {
      id: tx.id || tx.hash,
      hash: tx.hash || '',
      ledger: Number(tx.ledger ?? 0),
      createdAt: tx.created_at || '',
      successful: Boolean(tx.successful),
      feeChargedStroops,
      feeChargedXlm: Number.isFinite(feeChargedStroops)
        ? stroopsToXlm(feeChargedStroops)
        : '0',
      maxFeeStroops: Number(tx.max_fee ?? 0),
      operationCount: Number(tx.operation_count ?? 0),
      memoType: tx.memo_type || 'none',
      memo: tx.memo || '',
      sourceAccount: tx.source_account || '',
      explorerUrl: tx.hash ? `${STELLAR_EXPERT_TESTNET_TX}/${tx.hash}` : ''
    };
  });
}

/**
 * Fetches live account state and balances from Stellar Testnet Horizon.
 */
export async function fetchTestnetAccount(publicKey, fetchImpl = fetch) {
  if (!isValidEd25519PublicKey(publicKey)) {
    throw new Error('Invalid Stellar G... public key');
  }

  const url = `${HORIZON_TESTNET_URL}/accounts/${encodeURIComponent(publicKey)}`;
  const res = await fetchImpl(url, {
    headers: { Accept: 'application/json' }
  });

  if (res.status === 404) {
    return {
      exists: false,
      accountId: publicKey,
      sequence: '0',
      nextSequence: '1',
      subentryCount: 0,
      lastModifiedLedger: 0,
      xlmBalance: '0',
      balances: []
    };
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Horizon account lookup failed (${res.status}): ${text}`);
  }

  return parseHorizonAccount(await res.json());
}

/**
 * Fetches recent onchain transactions for a Stellar Testnet account.
 */
export async function fetchTestnetTransactions(
  publicKey,
  limit = 10,
  fetchImpl = fetch
) {
  if (!isValidEd25519PublicKey(publicKey)) {
    throw new Error('Invalid Stellar G... public key');
  }

  const url = `${HORIZON_TESTNET_URL}/accounts/${encodeURIComponent(
    publicKey
  )}/transactions?order=desc&limit=${encodeURIComponent(limit)}`;

  const res = await fetchImpl(url, {
    headers: { Accept: 'application/json' }
  });

  if (res.status === 404) {
    return [];
  }

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Horizon transactions lookup failed (${res.status}): ${text}`);
  }

  return parseHorizonTransactions(await res.json());
}

/**
 * Funds a Stellar Testnet account with 10,000 Testnet XLM via Friendbot.
 */
export async function fundWithFriendbot(publicKey, fetchImpl = fetch) {
  if (!isValidEd25519PublicKey(publicKey)) {
    throw new Error('Invalid Stellar G... public key');
  }

  const url = `${FRIENDBOT_TESTNET_URL}/?addr=${encodeURIComponent(publicKey)}`;
  const res = await fetchImpl(url, {
    headers: { Accept: 'application/json' }
  });

  const payload = await res.json().catch(() => ({}));

  if (!res.ok) {
    const detail =
      payload?.detail || payload?.title || `HTTP ${res.status}`;
    throw new Error(`Friendbot funding failed: ${detail}`);
  }

  return {
    funded: true,
    accountId: publicKey,
    hash: payload.hash || '',
    ledger: Number(payload.ledger ?? 0),
    successful: payload.successful !== false,
    feeChargedStroops: Number(payload.fee_charged ?? 100),
    explorerUrl: payload.hash
      ? `${STELLAR_EXPERT_TESTNET_TX}/${payload.hash}`
      : `${STELLAR_EXPERT_TESTNET_ACCT}/${publicKey}`
  };
}

/**
 * Submits a signed TransactionEnvelope XDR (Base64) to Stellar Testnet Horizon.
 */
export async function submitTestnetTransaction(
  envelopeXdrBase64,
  fetchImpl = fetch
) {
  const url = `${HORIZON_TESTNET_URL}/transactions`;
  const body = `tx=${encodeURIComponent(envelopeXdrBase64)}`;

  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json'
    },
    body
  });

  const payload = await res.json().catch(() => ({}));

  if (!res.ok) {
    const codes = payload?.extras?.result_codes;
    const codeMsg = codes
      ? ` [${codes.transaction || ''}${
          Array.isArray(codes.operations) ? `: ${codes.operations.join(',')}` : ''
        }]`
      : '';
    const detail = payload?.detail || payload?.title || `HTTP ${res.status}`;
    throw new Error(`Horizon submission failed: ${detail}${codeMsg}`);
  }

  return {
    submitted: true,
    hash: payload.hash || '',
    ledger: Number(payload.ledger ?? 0),
    successful: Boolean(payload.successful),
    feeChargedStroops: Number(payload.fee_charged ?? 0),
    feeChargedXlm: stroopsToXlm(Number(payload.fee_charged ?? 0)),
    createdAt: payload.created_at || '',
    explorerUrl: payload.hash ? `${STELLAR_EXPERT_TESTNET_TX}/${payload.hash}` : ''
  };
}
