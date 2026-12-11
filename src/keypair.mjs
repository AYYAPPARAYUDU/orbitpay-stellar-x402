/**
 * Ephemeral client-side Ed25519 keypair helper powered by standard WebCrypto.
 * Explicitly designed for Stellar Testnet demo accounts only — zero server custody.
 */

import {
  decodeEd25519PublicKey,
  decodeEd25519SecretSeed,
  encodeEd25519PublicKey,
  encodeEd25519SecretSeed
} from './strkey.mjs';

// RFC 8410 PKCS#8 header for 32-byte Ed25519 private key seed.
const ED25519_PKCS8_PREFIX = new Uint8Array([
  0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06,
  0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20
]);

function getSubtleCrypto() {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error('WebCrypto SubtleCrypto is unavailable in this environment');
  }
  return subtle;
}

function bytesEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

/**
 * Generates an ephemeral Ed25519 Stellar Testnet keypair using WebCrypto.
 * Keys remain strictly in browser/process memory unless explicitly copied by the user.
 */
export async function generateTestnetKeypair() {
  const subtle = getSubtleCrypto();
  let cryptoKeyPair;
  try {
    cryptoKeyPair = await subtle.generateKey('Ed25519', true, ['sign', 'verify']);
  } catch (err) {
    throw new Error(
      `Browser/runtime does not support WebCrypto Ed25519 (${err.message}). Paste a Stellar Testnet G... key or connect Freighter.`
    );
  }

  const rawPublicKey = new Uint8Array(
    await subtle.exportKey('raw', cryptoKeyPair.publicKey)
  );
  const pkcs8 = new Uint8Array(
    await subtle.exportKey('pkcs8', cryptoKeyPair.privateKey)
  );

  if (
    pkcs8.length !== 48 ||
    !bytesEqual(pkcs8.subarray(0, 16), ED25519_PKCS8_PREFIX)
  ) {
    throw new Error('Unexpected Ed25519 PKCS#8 export layout');
  }

  const rawSeed = pkcs8.slice(16, 48);
  const publicKey = encodeEd25519PublicKey(rawPublicKey);
  const secretSeed = encodeEd25519SecretSeed(rawSeed);

  return {
    publicKey,
    secretSeed,
    rawPublicKey,
    cryptoKeyPair,
    network: 'TESTNET_EPHEMERAL',
    createdAt: new Date().toISOString()
  };
}

/**
 * Imports a Stellar S... secret seed into a non-extractable WebCrypto Ed25519 signing key.
 * @param {string} secretSeed
 * @returns {Promise<CryptoKey>}
 */
export async function importSecretSeedAsCryptoKey(secretSeed) {
  const subtle = getSubtleCrypto();
  const rawSeed = decodeEd25519SecretSeed(secretSeed);
  const pkcs8 = new Uint8Array(48);
  pkcs8.set(ED25519_PKCS8_PREFIX, 0);
  pkcs8.set(rawSeed, 16);
  return subtle.importKey('pkcs8', pkcs8, 'Ed25519', false, ['sign']);
}

/**
 * Signs a 32-byte digest with a WebCrypto Ed25519 private key.
 * @param {CryptoKey} privateKey
 * @param {Uint8Array} digestBytes
 * @returns {Promise<Uint8Array>} 64-byte signature
 */
export async function signDigestWithCryptoKey(privateKey, digestBytes) {
  const subtle = getSubtleCrypto();
  const sig = await subtle.sign('Ed25519', privateKey, digestBytes);
  return new Uint8Array(sig);
}

/**
 * Verifies a 64-byte Ed25519 signature against a Stellar G... public key.
 * @param {string} publicKeyG
 * @param {Uint8Array} digestBytes
 * @param {Uint8Array} signatureBytes
 * @returns {Promise<boolean>}
 */
export async function verifySignatureWithPublicKey(
  publicKeyG,
  digestBytes,
  signatureBytes
) {
  const subtle = getSubtleCrypto();
  const rawPub = decodeEd25519PublicKey(publicKeyG);
  const cryptoPub = await subtle.importKey('raw', rawPub, 'Ed25519', false, [
    'verify'
  ]);
  return subtle.verify('Ed25519', cryptoPub, signatureBytes, digestBytes);
}
