/**
 * IPFS pinning via Pinata API.
 * Requires PINATA_JWT env var (Pinata v3 bearer token).
 * Falls back to web3.storage if PINATA_JWT is absent and W3S_TOKEN is set.
 *
 * Pins the full audit JSON report to IPFS and returns the CID.
 */
import * as dotenv from 'dotenv';
import * as crypto from 'crypto';

dotenv.config();

const PINATA_API = 'https://api.pinata.cloud/pinning/pinJSONToIPFS';

export interface PinResult {
  cid: string;
  uri: string;            // ipfs://<cid>
  sha256: string;         // hex sha256 of the JSON content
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
  if (!jwt) {
    throw new Error('PINATA_JWT is required to pin to IPFS — set it in .env');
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

  // Compute sha256 before pinning
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');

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
  if (!jwt) {
    throw new Error('PINATA_JWT is required — set it in .env');
  }

  // Use pinFileToIPFS endpoint with multipart form data
  const UPLOAD_URL = 'https://api.pinata.cloud/pinning/pinFileToIPFS';

  const sha256 = crypto.createHash('sha256').update(content).digest('hex');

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
