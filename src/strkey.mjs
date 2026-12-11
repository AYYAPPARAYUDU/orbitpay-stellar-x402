/**
 * Pure-ESM Stellar StrKey (RFC 4648 Base32 + CRC16-XModem) encoder/decoder.
 * Works identically in modern browsers and Node.js with zero external dependencies.
 */

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const BASE32_LOOKUP = new Map(
  Array.from(BASE32_ALPHABET).map((ch, idx) => [ch, idx])
);

export const STRKEY_VERSION = Object.freeze({
  ed25519PublicKey: 6 << 3, // 48 -> 'G'
  ed25519SecretSeed: 18 << 3 // 144 -> 'S'
});

/**
 * Computes Stellar's CRC16-XModem checksum (polynomial 0x1021, initial 0x0000).
 * @param {Uint8Array} bytes
 * @returns {number} 16-bit unsigned integer
 */
export function crc16XModem(bytes) {
  let crc = 0x0000;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i] << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      if ((crc & 0x8000) !== 0) {
        crc = ((crc << 1) ^ 0x1021) & 0xffff;
      } else {
        crc = (crc << 1) & 0xffff;
      }
    }
  }
  return crc;
}

/**
 * Encodes bytes to unpadded uppercase RFC 4648 Base32.
 * @param {Uint8Array} bytes
 * @returns {string}
 */
export function base32Encode(bytes) {
  let bits = 0;
  let value = 0;
  let output = '';

  for (let i = 0; i < bytes.length; i += 1) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

/**
 * Decodes unpadded uppercase RFC 4648 Base32 into bytes.
 * @param {string} encoded
 * @returns {Uint8Array}
 */
export function base32Decode(encoded) {
  if (typeof encoded !== 'string' || encoded.length === 0) {
    throw new Error('StrKey must be a non-empty string');
  }
  if (encoded.includes('=')) {
    throw new Error('Stellar StrKey must not contain base32 padding');
  }

  let bits = 0;
  let value = 0;
  const bytes = [];

  for (let i = 0; i < encoded.length; i += 1) {
    const ch = encoded[i];
    const idx = BASE32_LOOKUP.get(ch);
    if (idx === undefined) {
      throw new Error(`Invalid base32 character "${ch}" in StrKey`);
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }

  if (bits >= 5 || ((value << (8 - bits)) & 0xff) !== 0) {
    throw new Error('Non-zero trailing bits in Base32 StrKey');
  }

  return new Uint8Array(bytes);
}

/**
 * Encodes a 32-byte payload with Stellar version byte and 2-byte little-endian CRC16-XModem.
 * @param {number} versionByte
 * @param {Uint8Array} rawPayload
 * @returns {string}
 */
export function encodeStrKey(versionByte, rawPayload) {
  if (!(rawPayload instanceof Uint8Array) || rawPayload.length !== 32) {
    throw new Error('StrKey payload must be a 32-byte Uint8Array');
  }

  const body = new Uint8Array(35);
  body[0] = versionByte;
  body.set(rawPayload, 1);

  const checksum = crc16XModem(body.subarray(0, 33));
  body[33] = checksum & 0xff;
  body[34] = (checksum >>> 8) & 0xff;

  return base32Encode(body);
}

/**
 * Decodes and validates a 56-character Stellar StrKey.
 * @param {number} expectedVersionByte
 * @param {string} encoded
 * @returns {Uint8Array} 32-byte raw payload
 */
export function decodeStrKey(expectedVersionByte, encoded) {
  if (typeof encoded !== 'string' || encoded.length !== 56) {
    throw new Error('Stellar StrKey must be exactly 56 characters');
  }
  if (encoded !== encoded.toUpperCase()) {
    throw new Error('Stellar StrKey must be uppercase');
  }

  const decoded = base32Decode(encoded);
  if (decoded.length !== 35) {
    throw new Error(`Invalid decoded StrKey length: ${decoded.length}`);
  }

  const versionByte = decoded[0];
  if (versionByte !== expectedVersionByte) {
    throw new Error(
      `Unexpected StrKey version byte ${versionByte}; expected ${expectedVersionByte}`
    );
  }

  const payloadWithVersion = decoded.subarray(0, 33);
  const expectedChecksum = crc16XModem(payloadWithVersion);
  const actualChecksum = decoded[33] | (decoded[34] << 8);

  if (expectedChecksum !== actualChecksum) {
    throw new Error('Invalid Stellar StrKey CRC16-XModem checksum');
  }

  return decoded.slice(1, 33);
}

export function encodeEd25519PublicKey(rawPublicKey) {
  return encodeStrKey(STRKEY_VERSION.ed25519PublicKey, rawPublicKey);
}

export function decodeEd25519PublicKey(address) {
  return decodeStrKey(STRKEY_VERSION.ed25519PublicKey, address);
}

export function encodeEd25519SecretSeed(rawSeed) {
  return encodeStrKey(STRKEY_VERSION.ed25519SecretSeed, rawSeed);
}

export function decodeEd25519SecretSeed(seed) {
  return decodeStrKey(STRKEY_VERSION.ed25519SecretSeed, seed);
}

export function isValidEd25519PublicKey(address) {
  try {
    decodeEd25519PublicKey(address);
    return true;
  } catch {
    return false;
  }
}

export function isValidEd25519SecretSeed(seed) {
  try {
    decodeEd25519SecretSeed(seed);
    return true;
  } catch {
    return false;
  }
}

export function shortenAddress(address, lead = 6, tail = 6) {
  if (typeof address !== 'string' || address.length <= lead + tail + 3) {
    return address || '';
  }
  return `${address.slice(0, lead)}...${address.slice(-tail)}`;
}
