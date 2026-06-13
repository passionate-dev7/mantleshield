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
import { keccak256, encodePacked, toBytes, toHex } from 'viem';
import { getAgentAccount, getWalletClient } from './chain.js';
import type { Finding, SignedFindingInput } from './types.js';

// ---------------------------------------------------------------------------
// EIP-712 domain name — MUST match the contract's DOMAIN_SEPARATOR, which uses
// keccak256("MantleShield"). The struct primaryType MUST match the contract's
// AUDIT_TYPEHASH name "AuditAttestation". A mismatch makes every on-chain
// verification revert with "Invalid agent signature".
// ---------------------------------------------------------------------------
const DOMAIN_NAME = 'MantleShield';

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
 * Sign the full audit struct. Binds every consequential field plus the submitting
 * auditor, exactly matching AuditAttestation.AUDIT_TYPEHASH:
 *   AuditAttestation(bytes32 targetHash,bytes32 findingsURIHash,bytes32 pocRoot,
 *                    bytes32 gasAttestationId,uint8 riskScore,uint256 agentId,
 *                    uint256 stakedRep,uint256 nonce,address auditor)
 *
 * The contract hashes findingsURI on-chain (keccak256(bytes(findingsURI))), so we
 * pass the precomputed hash here as a bytes32 field. `auditor` MUST be the wallet
 * that submits the tx (the agent hot wallet), because the contract enforces
 * msg.sender == agentWallet and recovers over msg.sender.
 */
export async function signAuditDigest(
  targetHash: `0x${string}`,
  findingsURI: string,
  pocRoot: `0x${string}`,
  gasAttestationId: `0x${string}`,
  riskScore: number,
  agentId: bigint,
  stakedRep: bigint,
  nonce: bigint,
  auditor: `0x${string}`,
): Promise<`0x${string}`> {
  const walletClient = getWalletClient();
  const account = getAgentAccount();

  const domain = {
    name: DOMAIN_NAME,
    version: '1',
    chainId: getChainId(),
    verifyingContract: getAttestationAddress(),
  } as const;

  const types = {
    AuditAttestation: [
      { name: 'targetHash', type: 'bytes32' },
      { name: 'findingsURIHash', type: 'bytes32' },
      { name: 'pocRoot', type: 'bytes32' },
      { name: 'gasAttestationId', type: 'bytes32' },
      { name: 'riskScore', type: 'uint8' },
      { name: 'agentId', type: 'uint256' },
      { name: 'stakedRep', type: 'uint256' },
      { name: 'nonce', type: 'uint256' },
      { name: 'auditor', type: 'address' },
    ],
  } as const;

  const message = {
    targetHash,
    findingsURIHash: keccak256(toBytes(findingsURI)),
    pocRoot,
    gasAttestationId,
    riskScore,
    agentId,
    stakedRep,
    nonce,
    auditor,
  } as const;

  return walletClient.signTypedData({
    account,
    domain,
    types,
    primaryType: 'AuditAttestation',
    message,
  });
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
    name: DOMAIN_NAME,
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
 * Compute the commit hash for commit-reveal. MUST match the contract's
 * keccak256(abi.encodePacked(targetHash, pocRoot, nonce)) — note encodePacked,
 * not encode. Using abi.encode here would produce a commitment that never matches
 * the on-chain expectedCommitment, so attest() would always revert.
 */
export function computeCommitment(
  targetHash: `0x${string}`,
  pocRoot: `0x${string}`,
  nonce: bigint,
): `0x${string}` {
  return keccak256(
    encodePacked(['bytes32', 'bytes32', 'uint256'], [targetHash, pocRoot, nonce]),
  );
}
