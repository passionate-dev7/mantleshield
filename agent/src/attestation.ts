/**
 * On-chain attestation via AuditAttestation.sol and GasAttestation.sol.
 *
 * Uses commit-reveal pattern:
 *   1. commit(keccak256(targetHash, pocRoot, nonce))
 *   2. attest(...) — reveals the committed data
 *
 * For self-sequenced agents (no commit timing requirement), uses attestDirect().
 * Requires ATTESTATION_ADDR and GAS_ATTESTATION_ADDR in environment.
 */
import { keccak256, encodePacked, toHex } from 'viem';
import type { AuditReport, GasBenchmarkResult, SignedFindingInput } from './types.js';
import { getPublicClient, getWalletClient, getAgentAccount } from './chain.js';
import { computeCommitment } from './eip712.js';
import AuditAttestationABI from '../../contracts/abis/AuditAttestation.json' with { type: 'json' };
import GasAttestationABI from '../../contracts/abis/GasAttestation.json' with { type: 'json' };

function getAttestationAddr(): `0x${string}` {
  const addr = process.env.ATTESTATION_ADDR;
  if (!addr) throw new Error('ATTESTATION_ADDR not set — deploy contracts first');
  return addr as `0x${string}`;
}

function getGasAttestationAddr(): `0x${string}` {
  const addr = process.env.GAS_ATTESTATION_ADDR;
  if (!addr) throw new Error('GAS_ATTESTATION_ADDR not set — deploy contracts first');
  return addr as `0x${string}`;
}

// ---------------------------------------------------------------------------
// Get current agent nonce from on-chain commitNonce mapping
// ---------------------------------------------------------------------------

async function getCommitNonce(agentWallet: `0x${string}`): Promise<bigint> {
  const publicClient = getPublicClient();
  const nonce = await publicClient.readContract({
    address: getAttestationAddr(),
    abi: AuditAttestationABI,
    functionName: 'commitNonce',
    args: [agentWallet],
  }) as bigint;
  return nonce;
}

// ---------------------------------------------------------------------------
// Commit phase
// ---------------------------------------------------------------------------

export async function submitCommit(
  targetHash: `0x${string}`,
  pocRoot: `0x${string}`,
  nonce: bigint,
): Promise<`0x${string}`> {
  const walletClient = getWalletClient();
  const publicClient = getPublicClient();

  const commitment = computeCommitment(targetHash, pocRoot, nonce);

  const txHash = await walletClient.writeContract({
    address: getAttestationAddr(),
    abi: AuditAttestationABI,
    functionName: 'commit',
    args: [commitment],
  });

  await publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 120_000 });
  console.log(`[attest] Committed: ${commitment} (tx: ${txHash})`);
  return txHash;
}

// ---------------------------------------------------------------------------
// Attest phase (commit-reveal)
// ---------------------------------------------------------------------------

export async function submitAttestation(
  targetHash: `0x${string}`,
  findingsURI: string,
  pocRoot: `0x${string}`,
  gasAttestationId: `0x${string}`,
  riskScore: number,
  agentId: bigint,
  stakedRep: bigint,
  nonce: bigint,
  agentSignature: `0x${string}`,
): Promise<{ auditId: bigint; txHash: `0x${string}` }> {
  const walletClient = getWalletClient();
  const publicClient = getPublicClient();

  const txHash = await walletClient.writeContract({
    address: getAttestationAddr(),
    abi: AuditAttestationABI,
    functionName: 'attest',
    args: [
      targetHash,
      findingsURI,
      pocRoot,
      gasAttestationId,
      riskScore,
      agentId,
      stakedRep,
      nonce,
      agentSignature,
    ],
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 120_000 });
  if (receipt.status !== 'success') {
    throw new Error(`AuditAttestation.attest() reverted: ${txHash}`);
  }

  // Extract auditId from Attested event logs
  // Event: Attested(uint256 indexed auditId, bytes32 indexed targetHash, ...)
  const log = receipt.logs.find(
    (l) => l.address.toLowerCase() === getAttestationAddr().toLowerCase(),
  );
  const auditId = log?.topics[1] ? BigInt(log.topics[1]) : 1n;

  console.log(`[attest] Attested audit #${auditId} (tx: ${txHash})`);
  return { auditId, txHash };
}

// ---------------------------------------------------------------------------
// attestDirect (bypass commit-reveal for self-sequenced agents)
// ---------------------------------------------------------------------------

export async function submitAttestationDirect(
  targetHash: `0x${string}`,
  findingsURI: string,
  pocRoot: `0x${string}`,
  gasAttestationId: `0x${string}`,
  riskScore: number,
  agentId: bigint,
  stakedRep: bigint,
  nonce: bigint,
  agentSignature: `0x${string}`,
): Promise<{ auditId: bigint; txHash: `0x${string}` }> {
  const walletClient = getWalletClient();
  const publicClient = getPublicClient();

  const txHash = await walletClient.writeContract({
    address: getAttestationAddr(),
    abi: AuditAttestationABI,
    functionName: 'attestDirect',
    args: [
      targetHash,
      findingsURI,
      pocRoot,
      gasAttestationId,
      riskScore,
      agentId,
      stakedRep,
      nonce,
      agentSignature,
    ],
  });

  const receipt = await publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 120_000 });
  if (receipt.status !== 'success') {
    throw new Error(`AuditAttestation.attestDirect() reverted: ${txHash}`);
  }

  const log = receipt.logs.find(
    (l) => l.address.toLowerCase() === getAttestationAddr().toLowerCase(),
  );
  const auditId = log?.topics[1] ? BigInt(log.topics[1]) : 1n;

  console.log(`[attest] Direct attested audit #${auditId} (tx: ${txHash})`);
  return { auditId, txHash };
}

// ---------------------------------------------------------------------------
// Record signed findings on-chain
// ---------------------------------------------------------------------------

export async function recordFindingsOnChain(
  auditId: bigint,
  signedFindings: SignedFindingInput[],
): Promise<`0x${string}`> {
  if (signedFindings.length === 0) return '0x';

  const walletClient = getWalletClient();
  const publicClient = getPublicClient();

  const txHash = await walletClient.writeContract({
    address: getAttestationAddr(),
    abi: AuditAttestationABI,
    functionName: 'recordFindings',
    args: [auditId, signedFindings],
  });

  await publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 120_000 });
  console.log(`[attest] Recorded ${signedFindings.length} findings for audit #${auditId}`);
  return txHash;
}

// ---------------------------------------------------------------------------
// Link gas records to audit batch
// ---------------------------------------------------------------------------

export async function linkGasRecordsToAudit(
  auditBatchId: `0x${string}`,
  recordIds: bigint[],
): Promise<`0x${string}`> {
  if (recordIds.length === 0) return '0x';

  const walletClient = getWalletClient();
  const publicClient = getPublicClient();

  const txHash = await walletClient.writeContract({
    address: getGasAttestationAddr(),
    abi: GasAttestationABI,
    functionName: 'linkToAudit',
    args: [auditBatchId, recordIds],
  });

  await publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 120_000 });
  console.log(`[attest] Linked ${recordIds.length} gas records to audit batch ${auditBatchId}`);
  return txHash;
}

// ---------------------------------------------------------------------------
// Read audit record from chain
// ---------------------------------------------------------------------------

export async function getAuditRecord(auditId: bigint): Promise<unknown> {
  const publicClient = getPublicClient();
  return publicClient.readContract({
    address: getAttestationAddr(),
    abi: AuditAttestationABI,
    functionName: 'getRecord',
    args: [auditId],
  });
}

// ---------------------------------------------------------------------------
// Challenge a finding
// ---------------------------------------------------------------------------

export async function challengeFinding(
  auditId: bigint,
  evidenceHash: `0x${string}`,
): Promise<`0x${string}`> {
  const walletClient = getWalletClient();
  const publicClient = getPublicClient();

  const txHash = await walletClient.writeContract({
    address: getAttestationAddr(),
    abi: AuditAttestationABI,
    functionName: 'challengeFinding',
    args: [auditId, evidenceHash],
  });

  await publicClient.waitForTransactionReceipt({ hash: txHash, timeout: 120_000 });
  console.log(`[attest] Challenge filed for audit #${auditId}`);
  return txHash;
}
