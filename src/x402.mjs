/**
 * OrbitPay x402 Machine-Payable Quote Builder, Spending Guardrail Verifier,
 * and Pure-ESM Stellar Testnet TransactionEnvelope XDR Builder.
 */

import {
  decodeEd25519PublicKey,
  isValidEd25519PublicKey
} from './strkey.mjs';

export const STROOPS_PER_XLM = 10_000_000n;
export const BASE_FEE_STROOPS = 100;
export const TESTNET_NETWORK_PASSPHRASE = 'Test SDF Network ; September 2015';
export const MAX_MEMO_TEXT_BYTES = 28;

const textEncoder = new TextEncoder();

/**
 * Converts a decimal XLM/asset string or number (max 7 decimal places) into exact stroops (BigInt).
 * @param {string|number} value
 * @returns {bigint}
 */
export function xlmToStroops(value) {
  const str = String(value ?? '').trim();
  if (!/^\d+(\.\d{1,7})?$/.test(str)) {
    throw new Error(
      `Invalid Stellar amount "${str}": must be non-negative with up to 7 decimal places`
    );
  }
  const [whole, frac = ''] = str.split('.');
  const paddedFrac = frac.padEnd(7, '0');
  return BigInt(whole) * STROOPS_PER_XLM + BigInt(paddedFrac);
}

/**
 * Formats integer stroops into a clean decimal XLM string.
 * @param {bigint|number|string} stroopsInput
 * @returns {string}
 */
export function stroopsToXlm(stroopsInput) {
  const stroops = BigInt(stroopsInput);
  if (stroops < 0n) {
    throw new Error('Stroops amount cannot be negative');
  }
  const whole = stroops / STROOPS_PER_XLM;
  const frac = (stroops % STROOPS_PER_XLM).toString().padStart(7, '0');
  const trimmedFrac = frac.replace(/0+$/, '');
  return trimmedFrac.length > 0 ? `${whole}.${trimmedFrac}` : `${whole}`;
}

export function utf8ByteLength(str) {
  return textEncoder.encode(String(str ?? '')).length;
}

/**
 * Builds a canonical machine-payable x402 quote payload for Stellar Testnet.
 */
export function buildX402Quote({
  quoteId,
  resource = '/api/v1/ai-inference',
  description = 'Pay-per-call AI agent inference & compliance quote',
  assetCode = 'XLM',
  assetIssuer = null,
  amountXlm = '1.5',
  maxFeeStroops = BASE_FEE_STROOPS,
  payTo,
  payer = '',
  memo = 'x402:orbit-call',
  ttlSeconds = 300,
  milestoneId = 'ms-01',
  milestoneLabel = 'Inference Call Settlement',
  nowMs = Date.now()
} = {}) {
  const normalizedCode = String(assetCode || 'XLM').trim().toUpperCase();
  if (!/^[A-Z0-9]{1,12}$/.test(normalizedCode)) {
    throw new Error(`Invalid asset code "${assetCode}"`);
  }

  const amountStroopsBig = xlmToStroops(amountXlm);
  const feeNum = Number(maxFeeStroops);
  if (!Number.isInteger(feeNum) || feeNum < BASE_FEE_STROOPS) {
    throw new Error(`maxFeeStroops must be an integer >= ${BASE_FEE_STROOPS}`);
  }

  const ttl = Number(ttlSeconds);
  if (!Number.isFinite(ttl) || ttl <= 0) {
    throw new Error('ttlSeconds must be a positive number');
  }

  const createdAt = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + ttl * 1000).toISOString();
  const id =
    quoteId ||
    `x402-${Math.abs(Math.floor(nowMs / 1000)).toString(36)}-${Math.random()
      .toString(36)
      .slice(2, 7)}`;

  return {
    x402Version: 1,
    scheme: 'stellar-testnet-x402',
    network: 'stellar:testnet',
    networkPassphrase: TESTNET_NETWORK_PASSPHRASE,
    quoteId: id,
    resource,
    description,
    asset: {
      code: normalizedCode,
      assetType: normalizedCode === 'XLM' ? 'native' : 'credit_alphanum4',
      issuer: normalizedCode === 'XLM' ? null : assetIssuer || null
    },
    amountXlm: stroopsToXlm(amountStroopsBig),
    amountStroops: amountStroopsBig.toString(),
    maxFeeStroops: feeNum,
    maxFeeXlm: stroopsToXlm(feeNum),
    payTo: String(payTo || '').trim(),
    payer: String(payer || '').trim(),
    memo: String(memo || '').trim(),
    createdAt,
    expiresAt,
    milestone: {
      id: milestoneId,
      label: milestoneLabel
    }
  };
}

/**
 * Verifies an x402 payment quote against deterministic agent spending guardrails.
 */
export function verifySpendingPolicy(quote, policy = {}, usageState = {}) {
  const {
    maxPerCallXlm = '10',
    dailyBudgetXlm = '100',
    maxFeeStroops = 1000,
    allowlist = [],
    requireAllowlist = true,
    blockSelfPay = true
  } = policy;

  const spentTodayStroops = BigInt(usageState.spentTodayStroops ?? 0);
  const nowMs = usageState.nowMs ?? Date.now();

  const checks = [];

  // 1. Destination StrKey check
  const payToValid = isValidEd25519PublicKey(quote?.payTo);
  checks.push({
    id: 'dest_strkey',
    label: 'Recipient G... StrKey CRC16 checksum',
    passed: payToValid,
    detail: payToValid
      ? `Valid Stellar Ed25519 account (${quote.payTo.slice(0, 6)}...${quote.payTo.slice(-4)})`
      : 'Recipient is missing or failed Stellar StrKey CRC16-XModem validation'
  });

  // 2. Payer StrKey & self-pay guardrail
  const hasPayer = Boolean(quote?.payer);
  const payerValid = !hasPayer || isValidEd25519PublicKey(quote.payer);
  const notSelfPay = !blockSelfPay || !hasPayer || quote.payer !== quote.payTo;
  checks.push({
    id: 'payer_guard',
    label: 'Payer StrKey & non-self-transfer guard',
    passed: payerValid && notSelfPay,
    detail: !payerValid
      ? 'Payer public key failed Stellar StrKey validation'
      : !notSelfPay
        ? 'Blocked: payer and recipient address are identical'
        : hasPayer
          ? 'Valid distinct payer and recipient accounts'
          : 'Payer not yet bound (simulation mode)'
  });

  // 3. Positive amount check
  let amountStroops = 0n;
  let amountValid = false;
  try {
    amountStroops = BigInt(quote?.amountStroops ?? 0);
    amountValid = amountStroops > 0n;
  } catch {
    amountValid = false;
  }
  checks.push({
    id: 'positive_amount',
    label: 'Non-zero positive stroop amount',
    passed: amountValid,
    detail: amountValid
      ? `${quote.amountXlm} ${quote.asset?.code || 'XLM'} (${amountStroops.toString()} stroops)`
      : 'Amount must be greater than 0 stroops'
  });

  // 4. Per-call cap
  const perCallCapStroops = xlmToStroops(maxPerCallXlm);
  const withinPerCall = amountValid && amountStroops <= perCallCapStroops;
  checks.push({
    id: 'per_call_cap',
    label: `Per-call cap <= ${stroopsToXlm(perCallCapStroops)} XLM`,
    passed: withinPerCall,
    detail: withinPerCall
      ? `${stroopsToXlm(amountStroops)} <= ${stroopsToXlm(perCallCapStroops)} XLM`
      : `Quote exceeds per-call limit (${stroopsToXlm(amountStroops)} > ${stroopsToXlm(perCallCapStroops)} XLM)`
  });

  // 5. Daily streaming budget cap
  const dailyBudgetStroops = xlmToStroops(dailyBudgetXlm);
  const projectedSpend = spentTodayStroops + amountStroops;
  const withinDaily = amountValid && projectedSpend <= dailyBudgetStroops;
  const remainingDailyStroops =
    dailyBudgetStroops > projectedSpend ? dailyBudgetStroops - projectedSpend : 0n;
  checks.push({
    id: 'daily_budget',
    label: `Daily streaming budget <= ${stroopsToXlm(dailyBudgetStroops)} XLM`,
    passed: withinDaily,
    detail: withinDaily
      ? `Projected ${stroopsToXlm(projectedSpend)} / ${stroopsToXlm(dailyBudgetStroops)} XLM`
      : `Exceeds daily budget (${stroopsToXlm(projectedSpend)} > ${stroopsToXlm(dailyBudgetStroops)} XLM)`
  });

  // 6. Destination allowlist
  const normalizedAllowlist = (Array.isArray(allowlist) ? allowlist : [])
    .map((addr) => String(addr).trim())
    .filter(Boolean);
  const allowlistSatisfied =
    !requireAllowlist ||
    (payToValid && normalizedAllowlist.includes(quote.payTo));
  checks.push({
    id: 'allowlist',
    label: 'Destination allowlist policy',
    passed: allowlistSatisfied,
    detail: !requireAllowlist
      ? 'Allowlist enforcement disabled by policy'
      : allowlistSatisfied
        ? 'Recipient is explicitly allowlisted'
        : 'Recipient is NOT in agent allowlist'
  });

  // 7. Quote expiry
  const expiresMs = Date.parse(quote?.expiresAt || '');
  const notExpired = Number.isFinite(expiresMs) && nowMs <= expiresMs;
  checks.push({
    id: 'ttl_expiry',
    label: 'x402 quote freshness (TTL)',
    passed: notExpired,
    detail: notExpired
      ? `Valid until ${quote.expiresAt}`
      : 'x402 quote is expired or has invalid expiresAt timestamp'
  });

  // 8. Memo protocol limit (<= 28 UTF-8 bytes)
  const memoBytes = utf8ByteLength(quote?.memo || '');
  const memoValid = memoBytes <= MAX_MEMO_TEXT_BYTES;
  checks.push({
    id: 'memo_bytes',
    label: `Stellar MEMO_TEXT <= ${MAX_MEMO_TEXT_BYTES} UTF-8 bytes`,
    passed: memoValid,
    detail: `${memoBytes} / ${MAX_MEMO_TEXT_BYTES} bytes used`
  });

  // 9. Fee ceiling
  const quoteFee = Number(quote?.maxFeeStroops ?? BASE_FEE_STROOPS);
  const feeValid =
    Number.isInteger(quoteFee) &&
    quoteFee >= BASE_FEE_STROOPS &&
    quoteFee <= Number(maxFeeStroops);
  checks.push({
    id: 'fee_ceiling',
    label: `Horizon base fee <= ${maxFeeStroops} stroops`,
    passed: feeValid,
    detail: `${quoteFee} stroops (${stroopsToXlm(quoteFee)} XLM)`
  });

  const failedChecks = checks.filter((c) => !c.passed);
  const allowed = failedChecks.length === 0;

  return {
    allowed,
    decision: allowed ? 'ALLOW' : 'DENY',
    passedCount: checks.length - failedChecks.length,
    totalCount: checks.length,
    checks,
    remainingDailyStroops: remainingDailyStroops.toString(),
    remainingDailyXlm: stroopsToXlm(remainingDailyStroops),
    summary: allowed
      ? `ALLOW: All ${checks.length} OrbitPay x402 guardrails satisfied.`
      : `DENY: Blocked by ${failedChecks.map((c) => c.id).join(', ')}.`
  };
}

// ---------------------------------------------------------------------------
// Pure-ESM Stellar XDR Builder (TransactionV1Envelope + PaymentOp)
// ---------------------------------------------------------------------------

class XdrWriter {
  constructor() {
    this.chunks = [];
    this.length = 0;
  }

  writeBytes(uint8) {
    this.chunks.push(uint8);
    this.length += uint8.length;
  }

  writeInt32(val) {
    const buf = new Uint8Array(4);
    new DataView(buf.buffer).setInt32(0, val, false);
    this.writeBytes(buf);
  }

  writeUint32(val) {
    const buf = new Uint8Array(4);
    new DataView(buf.buffer).setUint32(0, val >>> 0, false);
    this.writeBytes(buf);
  }

  writeInt64(val) {
    const buf = new Uint8Array(8);
    new DataView(buf.buffer).setBigInt64(0, BigInt(val), false);
    this.writeBytes(buf);
  }

  writeUint64(val) {
    const buf = new Uint8Array(8);
    new DataView(buf.buffer).setBigUint64(0, BigInt(val), false);
    this.writeBytes(buf);
  }

  writeVarOpaque(bytes) {
    this.writeUint32(bytes.length);
    this.writeBytes(bytes);
    const pad = (4 - (bytes.length % 4)) % 4;
    if (pad > 0) {
      this.writeBytes(new Uint8Array(pad));
    }
  }

  writeString(str, maxBytes) {
    const utf8 = textEncoder.encode(str);
    if (utf8.length > maxBytes) {
      throw new Error(`XDR string exceeds max ${maxBytes} bytes`);
    }
    this.writeVarOpaque(utf8);
  }

  toUint8Array() {
    const out = new Uint8Array(this.length);
    let offset = 0;
    for (const chunk of this.chunks) {
      out.set(chunk, offset);
      offset += chunk.length;
    }
    return out;
  }
}

export function bytesToBase64(bytes) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256(bytes) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WebCrypto SubtleCrypto is required for SHA-256 hashing');
  }
  return new Uint8Array(await subtle.digest('SHA-256', bytes));
}

function writeMuxedEd25519(writer, publicKeyG) {
  const rawPub = decodeEd25519PublicKey(publicKeyG);
  writer.writeInt32(0); // KEY_TYPE_ED25519
  writer.writeBytes(rawPub);
}

function writeAsset(writer, assetCode = 'XLM', assetIssuer = null) {
  const code = String(assetCode || 'XLM').toUpperCase();
  if (code === 'XLM') {
    writer.writeInt32(0); // ASSET_TYPE_NATIVE
    return;
  }
  if (!assetIssuer || !isValidEd25519PublicKey(assetIssuer)) {
    throw new Error(`Issued asset "${code}" requires a valid Stellar G... issuer`);
  }
  if (code.length <= 4) {
    writer.writeInt32(1); // ASSET_TYPE_CREDIT_ALPHANUM4
    const codeBytes = new Uint8Array(4);
    codeBytes.set(textEncoder.encode(code));
    writer.writeBytes(codeBytes);
    writer.writeInt32(0); // PUBLIC_KEY_TYPE_ED25519
    writer.writeBytes(decodeEd25519PublicKey(assetIssuer));
    return;
  }
  writer.writeInt32(2); // ASSET_TYPE_CREDIT_ALPHANUM12
  const codeBytes = new Uint8Array(12);
  codeBytes.set(textEncoder.encode(code));
  writer.writeBytes(codeBytes);
  writer.writeInt32(0);
  writer.writeBytes(decodeEd25519PublicKey(assetIssuer));
}

/**
 * Serializes a Stellar Transaction v1 body + computes its Testnet transaction hash.
 */
export async function buildPaymentTransactionXdr({
  sourcePublicKey,
  destinationPublicKey,
  sequenceNumber,
  amountStroops,
  feeStroops = BASE_FEE_STROOPS,
  memoText = '',
  assetCode = 'XLM',
  assetIssuer = null,
  timeBounds = null,
  networkPassphrase = TESTNET_NETWORK_PASSPHRASE
}) {
  const seq = BigInt(sequenceNumber);
  if (seq < 0n) {
    throw new Error('sequenceNumber must be non-negative');
  }
  const amount = BigInt(amountStroops);
  if (amount <= 0n) {
    throw new Error('amountStroops must be > 0');
  }
  const fee = Number(feeStroops);
  if (!Number.isInteger(fee) || fee < BASE_FEE_STROOPS) {
    throw new Error(`feeStroops must be >= ${BASE_FEE_STROOPS}`);
  }

  const txWriter = new XdrWriter();

  // Transaction.sourceAccount (MuxedAccount)
  writeMuxedEd25519(txWriter, sourcePublicKey);
  // Transaction.fee (uint32)
  txWriter.writeUint32(fee);
  // Transaction.seqNum (int64)
  txWriter.writeInt64(seq);

  // Transaction.cond (Preconditions)
  if (timeBounds && Number.isFinite(timeBounds.maxTime)) {
    txWriter.writeInt32(1); // PRECOND_TIME
    txWriter.writeUint64(BigInt(timeBounds.minTime ?? 0));
    txWriter.writeUint64(BigInt(timeBounds.maxTime));
  } else {
    txWriter.writeInt32(0); // PRECOND_NONE
  }

  // Transaction.memo
  if (memoText && memoText.length > 0) {
    txWriter.writeInt32(1); // MEMO_TEXT
    txWriter.writeString(memoText, MAX_MEMO_TEXT_BYTES);
  } else {
    txWriter.writeInt32(0); // MEMO_NONE
  }

  // Transaction.operations (1 PaymentOp)
  txWriter.writeUint32(1);
  txWriter.writeInt32(0); // Operation.sourceAccount optional = false
  txWriter.writeInt32(1); // OperationType.PAYMENT
  writeMuxedEd25519(txWriter, destinationPublicKey);
  writeAsset(txWriter, assetCode, assetIssuer);
  txWriter.writeInt64(amount);

  // Transaction.ext (v0)
  txWriter.writeInt32(0);

  const txBytes = txWriter.toUint8Array();

  // Build unsigned TransactionEnvelope (ENVELOPE_TYPE_TX = 2, 0 signatures)
  const unsignedEnv = new XdrWriter();
  unsignedEnv.writeInt32(2); // ENVELOPE_TYPE_TX
  unsignedEnv.writeBytes(txBytes);
  unsignedEnv.writeUint32(0); // 0 signatures
  const unsignedEnvelopeBytes = unsignedEnv.toUint8Array();

  // Compute Stellar network transaction hash:
  // SHA256( SHA256(networkPassphrase) || ENVELOPE_TYPE_TX (int32=2) || txBytes )
  const networkId = await sha256(textEncoder.encode(networkPassphrase));
  const taggedPreimage = new XdrWriter();
  taggedPreimage.writeBytes(networkId);
  taggedPreimage.writeInt32(2); // ENVELOPE_TYPE_TX
  taggedPreimage.writeBytes(txBytes);
  const txHashBytes = await sha256(taggedPreimage.toUint8Array());

  return {
    txBytes,
    txBase64: bytesToBase64(txBytes),
    unsignedEnvelopeBase64: bytesToBase64(unsignedEnvelopeBytes),
    networkIdHex: bytesToHex(networkId),
    txHashBytes,
    txHashHex: bytesToHex(txHashBytes),
    feeStroops: fee,
    feeXlm: stroopsToXlm(fee)
  };
}

/**
 * Attaches an Ed25519 signature to a serialized Transaction body to form a signed TransactionEnvelope XDR.
 */
export function attachSignatureToEnvelope({
  txBytes,
  publicKey,
  signatureBytes
}) {
  const rawPub = decodeEd25519PublicKey(publicKey);
  if (!(signatureBytes instanceof Uint8Array) || signatureBytes.length !== 64) {
    throw new Error('Ed25519 signature must be 64 bytes');
  }

  const hint = rawPub.slice(28, 32);
  const envWriter = new XdrWriter();
  envWriter.writeInt32(2); // ENVELOPE_TYPE_TX
  envWriter.writeBytes(txBytes);
  envWriter.writeUint32(1); // 1 signature
  envWriter.writeBytes(hint); // SignatureHint (4 bytes)
  envWriter.writeVarOpaque(signatureBytes); // Signature (64 bytes)

  return bytesToBase64(envWriter.toUint8Array());
}

/**
 * Builds and signs a Stellar Testnet Payment TransactionEnvelope XDR using a provided async signer.
 */
export async function buildSignedPaymentEnvelope({
  sourcePublicKey,
  destinationPublicKey,
  sequenceNumber,
  amountStroops,
  feeStroops = BASE_FEE_STROOPS,
  memoText = '',
  assetCode = 'XLM',
  assetIssuer = null,
  timeBounds = null,
  signDigest
}) {
  if (typeof signDigest !== 'function') {
    throw new Error('signDigest(txHashBytes) callback is required');
  }
  const built = await buildPaymentTransactionXdr({
    sourcePublicKey,
    destinationPublicKey,
    sequenceNumber,
    amountStroops,
    feeStroops,
    memoText,
    assetCode,
    assetIssuer,
    timeBounds
  });
  const signatureBytes = await signDigest(built.txHashBytes);
  const signedEnvelopeBase64 = attachSignatureToEnvelope({
    txBytes: built.txBytes,
    publicKey: sourcePublicKey,
    signatureBytes
  });

  return {
    ...built,
    signatureHex: bytesToHex(signatureBytes),
    signedEnvelopeBase64
  };
}
