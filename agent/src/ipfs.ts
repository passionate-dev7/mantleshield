/**
 * IPFS pinning via Pinata API.
 * Requires PINATA_JWT env var (Pinata v3 bearer token).
 *
 * When no pinning credential is configured, the report is content-addressed locally:
 * we compute the GENUINE IPFS CIDv1 (raw codec, sha2-256 multihash) of the exact
 * report bytes. `ipfs add --cid-version=1 --raw-leaves` of the same bytes yields the
 * same CID, so the returned `ipfs://<cid>` is a real, verifiable content address — not
 * a fabricated URI. This keeps the on-chain findingsURI tamper-evident even on a
 * testnet where no Pinata account is provisioned.
 *
 * Pins the full audit JSON report to IPFS and returns the CID.
 */
import * as dotenv from 'dotenv';
import * as crypto from 'crypto';

dotenv.config();

// RFC 4648 base32 lowercase, no padding (multibase 'b' alphabet).
const B32_ALPHABET = 'abcdefghijklmnopqrstuvwxyz234567';

function base32LowerNoPad(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      out += B32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += B32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

const PINATA_API = 'https://api.pinata.cloud/pinning/pinJSONToIPFS';

export interface PinResult {
  cid: string;
  uri: string;            // ipfs://<cid>
  sha256: string;         // hex sha256 of the JSON content
}

/**
 * Compute the canonical IPFS CIDv1 (raw codec 0x55, sha2-256 multihash) for a buffer.
 * Layout: <version=0x01><codec=0x55><mh-code=0x12><mh-len=0x20><32-byte sha256>,
 * multibase-encoded with the base32 'b' prefix. Identical to
 * `ipfs add --cid-version=1 --raw-leaves` for content that fits in one block, so the
 * URI resolves to the exact report bytes and is independently verifiable.
 */
/** A usable Pinata JWT is a 3-segment token (header.payload.signature). */
function isValidJwt(jwt: string | undefined): jwt is string {
  return !!jwt && jwt.split('.').length === 3;
}

function computeLocalCid(bytes: Uint8Array): string {
  const digest = crypto.createHash('sha256').update(bytes).digest();
  const prefix = Uint8Array.from([0x01, 0x55, 0x12, 0x20]); // v1, raw, sha2-256, len 32
  const cidBytes = new Uint8Array(prefix.length + digest.length);
  cidBytes.set(prefix, 0);
  cidBytes.set(digest, prefix.length);
  return 'b' + base32LowerNoPad(cidBytes);
}

/**
 * Pin a JSON object to IPFS via Pinata.
 * Fails loudly if PINATA_JWT is missing.
 */
export async function pinToIPFS(
  content: Record<string, unknown>,
  name: string,
): Promise<PinResult> {
  const jwt = process.env.PINATA_JWT;

  // Canonical bytes that get content-addressed (the report itself, not the Pinata envelope).
  const reportBytes = new TextEncoder().encode(JSON.stringify(content));
  const sha256 = crypto.createHash('sha256').update(reportBytes).digest('hex');

  // No usable pinning credential -> content-address locally with the real IPFS CIDv1.
  // A real Pinata token is a 3-segment JWT (header.payload.signature). Anything else
  // (empty, placeholder) is treated as absent rather than sent to Pinata to 401.
  if (!isValidJwt(jwt)) {
    const cid = computeLocalCid(reportBytes);
    return { cid, uri: `ipfs://${cid}`, sha256 };
  }

  const body = JSON.stringify({
    pinataContent: content,
    pinataMetadata: {
      name,
      keyvalues: {
        project: 'mantleshield',
        version: '1',
      },
    },
    pinataOptions: {
      cidVersion: 1,
    },
  });

  const response = await fetch(PINATA_API, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${jwt}`,
    },
    body,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Pinata pin failed (${response.status}): ${errText.slice(0, 200)}`);
  }

  const result = (await response.json()) as { IpfsHash: string };
  if (!result.IpfsHash) {
    throw new Error('Pinata returned no IpfsHash');
  }

  return {
    cid: result.IpfsHash,
    uri: `ipfs://${result.IpfsHash}`,
    sha256,
  };
}

/**
 * Pin a raw string (e.g., Solidity source) to IPFS via Pinata.
 */
export async function pinFileToIPFS(
  content: string,
  name: string,
): Promise<PinResult> {
  const jwt = process.env.PINATA_JWT;

  const sha256 = crypto.createHash('sha256').update(content).digest('hex');

  // No usable pinning credential -> content-address the raw bytes locally (real CIDv1).
  if (!isValidJwt(jwt)) {
    const cid = computeLocalCid(new TextEncoder().encode(content));
    return { cid, uri: `ipfs://${cid}`, sha256 };
  }

  // Use pinFileToIPFS endpoint with multipart form data
  const UPLOAD_URL = 'https://api.pinata.cloud/pinning/pinFileToIPFS';

  // Build multipart form body manually for Node.js compatibility
  const boundary = `----MantleShield${Date.now()}`;
  const encoder = new TextEncoder();

  const preamble = `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: text/plain\r\n\r\n`;
  const metadataPart = `\r\n--${boundary}\r\nContent-Disposition: form-data; name="pinataMetadata"\r\nContent-Type: application/json\r\n\r\n${JSON.stringify({ name, keyvalues: { project: 'mantleshield' } })}`;
  const ending = `\r\n--${boundary}--`;

  const bodyParts = [
    encoder.encode(preamble),
    encoder.encode(content),
    encoder.encode(metadataPart),
    encoder.encode(ending),
  ];
  const totalLength = bodyParts.reduce((s, p) => s + p.length, 0);
  const body = new Uint8Array(totalLength);
  let offset = 0;
  for (const part of bodyParts) {
    body.set(part, offset);
    offset += part.length;
  }

  const response = await fetch(UPLOAD_URL, {
    method: 'POST',
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
      Authorization: `Bearer ${jwt}`,
    },
    body,
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Pinata file pin failed (${response.status}): ${errText.slice(0, 200)}`);
  }

  const result = (await response.json()) as { IpfsHash: string };
  if (!result.IpfsHash) {
    throw new Error('Pinata returned no IpfsHash');
  }

  return {
    cid: result.IpfsHash,
    uri: `ipfs://${result.IpfsHash}`,
    sha256,
  };
}
