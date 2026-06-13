/**
 * EIP-712 signing for MantleShield findings and audit digests.
 *
 * Every individual finding is EIP-712 signed by the agent's hot wallet before
 * submission. Downstream validators can verify the signature without trusting
 * the LLM provider.
 *
 * Domain: matches AuditAttestation.sol DOMAIN_TYPEHASH exactly.
 * Finding typehash: matches FINDING_TYPEHASH in AuditAttestation.sol.
 */
import { keccak256, encodeAbiParameters, parseAbiParameters, toHex } from 'viem';
import { getAgentAccount, getWalletClient, mantleSepolia } from './chain.js';
import type { Finding, EIP712Domain, SignedFindingInput } from './types.js';

// ---------------------------------------------------------------------------
// Severity mapping: Finding severity string -> uint8 constant
// Matches AuditAttestation.sol SEV_* constants
// ---------------------------------------------------------------------------

const SEV_MAP: Record<Finding['severity'], number> = {
  INFO:     0,
  LOW:      1,
  MEDIUM:   2,
  HIGH:     3,
  CRITICAL: 4,
};

// ---------------------------------------------------------------------------
// EIP-712 domain
// ---------------------------------------------------------------------------

function getChainId(): number {
  const chainId = parseInt(process.env.CHAIN_ID ?? '5003', 10);
  return chainId;
}

function getAttestationAddress(): `0x${string}` {
  const addr = process.env.ATTESTATION_ADDR;
  if (!addr) {
    throw new Error('ATTESTATION_ADDR is required for EIP-712 signing — set it in .env');
  }
  return addr as `0x${string}`;
}

/**
 * Sign an audit-level digest (targetHash, agentId, riskScore, pocRoot, nonce).
 * Used in AuditAttestation.attest() and attestDirect().
 */
export async function signAuditDigest(
  targetHash: `0x${string}`,
  agentId: bigint,
  riskScore: number,
  pocRoot: `0x${string}`,
  nonce: bigint,
): Promise<`0x${string}`> {
  const walletClient = getWalletClient();

  const domain = {
    name: 'AuditAttestation',
    version: '1',
    chainId: getChainId(),
    verifyingContract: getAttestationAddress(),
  } as const;

  const types = {
    Audit: [
      { name: 'targetHash', type: 'bytes32' },
      { name: 'agentId', type: 'uint256' },
      { name: 'riskScore', type: 'uint8' },
      { name: 'pocRoot', type: 'bytes32' },
      { name: 'nonce', type: 'uint256' },
    ],
  } as const;

  const message = {
    targetHash,
    agentId,
    riskScore,
    pocRoot,
    nonce,
  } as const;

  const account = getAgentAccount();
  return walletClient.signTypedData({ account, domain, types, primaryType: 'Audit', message });
}

/**
 * Sign a single finding.
 * Produces the EIP-712 signature referenced in AuditAttestation.FINDING_TYPEHASH.
 */
export async function signFinding(
  targetHash: `0x${string}`,
  agentId: bigint,
  finding: Finding,
  nonce: bigint,
): Promise<SignedFindingInput> {
  const walletClient = getWalletClient();
  const account = getAgentAccount();

  // Compute findingId = keccak256(finding.id as utf8)
  const findingIdHash = keccak256(toHex(finding.id, { size: 32 }));

  const domain = {
    name: 'AuditAttestation',
    version: '1',
    chainId: getChainId(),
    verifyingContract: getAttestationAddress(),
  } as const;

  const types = {
    Finding: [
      { name: 'targetHash',  type: 'bytes32' },
      { name: 'agentId',     type: 'uint256' },
      { name: 'severity',    type: 'uint8'   },
      { name: 'findingId',   type: 'bytes32' },
      { name: 'rationale',   type: 'string'  },
      { name: 'nonce',       type: 'uint256' },
    ],
  } as const;

  const sevUint8 = SEV_MAP[finding.severity] ?? 0;

  const message = {
    targetHash,
    agentId,
    severity: sevUint8,
    findingId: findingIdHash,
    rationale: finding.rationale.slice(0, 500),
    nonce,
  } as const;

  const signature = await walletClient.signTypedData({
    account,
    domain,
    types,
    primaryType: 'Finding',
    message,
  });

  return {
    findingId: findingIdHash,
    severity: sevUint8,
    targetHash,
    rationale: finding.rationale.slice(0, 500),
    nonce,
    signature,
  };
}

/**
 * Sign all findings and return signed inputs ready for on-chain recordFindings().
 */
export async function signAllFindings(
  targetHash: `0x${string}`,
  agentId: bigint,
  findings: Finding[],
  baseNonce: bigint,
): Promise<SignedFindingInput[]> {
  const signed: SignedFindingInput[] = [];
  for (let i = 0; i < findings.length; i++) {
    try {
      const s = await signFinding(targetHash, agentId, findings[i], baseNonce + BigInt(i));
      signed.push(s);
    } catch (err) {
      console.warn(`[eip712] Failed to sign finding ${findings[i].id}: ${(err as Error).message}`);
    }
  }
  return signed;
}

/**
 * Compute commit hash for commit-reveal: keccak256(targetHash, pocRoot, nonce).
 */
export function computeCommitment(
  targetHash: `0x${string}`,
  pocRoot: `0x${string}`,
  nonce: bigint,
): `0x${string}` {
  const encoded = encodeAbiParameters(
    parseAbiParameters('bytes32 targetHash, bytes32 pocRoot, uint256 nonce'),
    [targetHash, pocRoot, nonce],
  );
  return keccak256(encoded);
}
