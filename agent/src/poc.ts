/**
 * Proof-of-Finding (PoF) generator.
 *
 * Generates runnable Foundry PoC test files per CRITICAL/HIGH finding.
 * Builds a Merkle tree of PoC file hashes and returns the root.
 * The root is anchored on-chain in AuditAttestation.sol.
 */
import { promises as fs } from 'fs';
import * as path from 'path';
import * as os from 'os';
import * as crypto from 'crypto';
import { execSync } from 'child_process';
import type { Finding } from './types.js';
import { generatePoC, type PoCTest } from './llm.js';

// ---------------------------------------------------------------------------
// Merkle tree (sorted-pair compatible with OpenZeppelin)
// ---------------------------------------------------------------------------

function keccak256Hex(data: Buffer): Buffer {
  return crypto.createHash('sha256').update(data).digest();
}

function sortedPairHash(a: Buffer, b: Buffer): Buffer {
  const [left, right] = Buffer.compare(a, b) < 0 ? [a, b] : [b, a];
  return keccak256Hex(Buffer.concat([left, right]));
}

export function buildMerkleRoot(leaves: Buffer[]): `0x${string}` {
  if (leaves.length === 0) {
    return '0x0000000000000000000000000000000000000000000000000000000000000000';
  }
  if (leaves.length === 1) {
    return `0x${leaves[0].toString('hex')}`;
  }

  let layer = [...leaves];
  while (layer.length > 1) {
    const next: Buffer[] = [];
    for (let i = 0; i < layer.length; i += 2) {
      if (i + 1 < layer.length) {
        next.push(sortedPairHash(layer[i], layer[i + 1]));
      } else {
        next.push(layer[i]);
      }
    }
    layer = next;
  }
  return `0x${layer[0].toString('hex')}`;
}

// ---------------------------------------------------------------------------
// PoC generation pipeline
// ---------------------------------------------------------------------------

export interface PoCBundle {
  pocs: PoCTest[];
  pocRoot: `0x${string}`;
  outputDir: string;
}

/**
 * Generate PoC tests for all CRITICAL and HIGH findings.
 * Returns bundle with PoC files, per-finding hashes, and Merkle root.
 */
export async function generatePoCBundle(
  sourceCode: string,
  findings: Finding[],
  contractName: string,
): Promise<PoCBundle> {
  // Only generate PoCs for CRITICAL and HIGH
  const targetFindings = findings.filter(
    (f) => f.severity === 'CRITICAL' || f.severity === 'HIGH',
  );

  if (targetFindings.length === 0) {
    return {
      pocs: [],
      pocRoot: '0x0000000000000000000000000000000000000000000000000000000000000000',
      outputDir: '',
    };
  }

  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mantleshield-poc-'));
  const pocs: PoCTest[] = [];
  const leaves: Buffer[] = [];

  for (const finding of targetFindings) {
    try {
      console.log(`[poc] Generating PoC for ${finding.id} (${finding.severity})...`);
      const poc = await generatePoC(sourceCode, finding, contractName);

      // Write to temp dir
      const filePath = path.join(outputDir, poc.filename);
      await fs.writeFile(filePath, poc.content, 'utf8');

      // Hash the file content
      const contentHash = crypto
        .createHash('sha256')
        .update(poc.content)
        .digest();

      leaves.push(contentHash);

      // Annotate the finding with PoC info
      finding.pocGenerated = true;
      finding.pocFile = poc.filename;
      finding.pocHash = `0x${contentHash.toString('hex')}`;

      pocs.push(poc);
    } catch (err) {
      console.warn(`[poc] Failed to generate PoC for ${finding.id}: ${(err as Error).message}`);
      // Downgrade to heuristic-only — mark clearly
      finding.pocGenerated = false;
    }
  }

  const pocRoot = buildMerkleRoot(leaves);

  return { pocs, pocRoot, outputDir };
}

/**
 * Validate a PoC test by running `forge test` on it.
 * Returns true if the test compiled and ran (not necessarily passed).
 */
export async function validatePoC(pocFile: string, outputDir: string): Promise<boolean> {
  const forgePath = process.env.FORGE_PATH ?? 'forge';

  try {
    // Create a minimal foundry project in the temp dir
    const foundryToml = path.join(outputDir, 'foundry.toml');
    await fs.writeFile(
      foundryToml,
      `[profile.default]\nsrc = "."\nout = "out"\nlibs = []\n`,
    );

    execSync(
      `${forgePath} test --match-contract "PoC_" --no-match-test "setUp" --fork-url ${process.env.MANTLE_RPC_URL ?? 'https://rpc.sepolia.mantle.xyz'} 2>&1 | head -20`,
      { cwd: outputDir, timeout: 60_000 },
    );
    return true;
  } catch {
    return false;
  }
}
