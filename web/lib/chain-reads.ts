// All chain reads go through this module. No direct viem calls from components.
// Every getLogs is bounded. Receipts use retryGetReceipt.

import { getPublicClient, boundedGetLogs, DEPLOY_BLOCK_NUMBER, RED_TEAM_DEPLOY_BLOCK_NUMBER } from './viem-client';
import { AUDIT_ATTESTATION_ABI, GAS_ATTESTATION_ABI, IDENTITY_REGISTRY_ABI, REPUTATION_REGISTRY_ABI, RED_TEAM_ARENA_ABI } from './abis';
import {
  AUDIT_ATTESTATION_ADDRESS,
  GAS_ATTESTATION_ADDRESS,
  IDENTITY_REGISTRY_ADDRESS,
  REPUTATION_REGISTRY_ADDRESS,
  RED_TEAM_ARENA_ADDRESS,
  isAuditContractDeployed,
  isGasContractDeployed,
  isIdentityRegistryDeployed,
  isReputationRegistryDeployed,
  isRedTeamArenaDeployed,
} from './contracts';
import type {
  AuditRecord,
  SignedFinding,
  GasRecord,
  AttestedEvent,
  RepFeedbackEvent,
  RedTeamBounty,
  RedTeamEvent,
} from './types';

// ── Audit Attestation reads ───────────────────────────────────────────────────

export async function fetchAuditCount(): Promise<bigint> {
  if (!isAuditContractDeployed) return 0n;
  const client = getPublicClient();
  return client.readContract({
    address: AUDIT_ATTESTATION_ADDRESS,
    abi: AUDIT_ATTESTATION_ABI,
    functionName: 'auditCount',
  });
}

export async function fetchAuditRecord(auditId: bigint): Promise<AuditRecord> {
  if (!isAuditContractDeployed) {
    throw new Error('AuditAttestation contract is not deployed yet. Set NEXT_PUBLIC_AUDIT_ATTESTATION_ADDR in .env.local.');
  }
  const client = getPublicClient();
  const raw = await client.readContract({
    address: AUDIT_ATTESTATION_ADDRESS,
    abi: AUDIT_ATTESTATION_ABI,
    functionName: 'getRecord',
    args: [auditId],
  });
  return raw as unknown as AuditRecord;
}

export async function fetchSignedFindings(auditId: bigint): Promise<SignedFinding[]> {
  if (!isAuditContractDeployed) return [];
  const client = getPublicClient();
  const raw = await client.readContract({
    address: AUDIT_ATTESTATION_ADDRESS,
    abi: AUDIT_ATTESTATION_ABI,
    functionName: 'getFindings',
    args: [auditId],
  });
  return raw as unknown as SignedFinding[];
}

export async function fetchIsChallenged(auditId: bigint): Promise<boolean> {
  if (!isAuditContractDeployed) return false;
  const client = getPublicClient();
  return client.readContract({
    address: AUDIT_ATTESTATION_ADDRESS,
    abi: AUDIT_ATTESTATION_ABI,
    functionName: 'isChallenged',
    args: [auditId],
  });
}

export async function fetchIsInChallengeWindow(auditId: bigint): Promise<boolean> {
  if (!isAuditContractDeployed) return false;
  const client = getPublicClient();
  return client.readContract({
    address: AUDIT_ATTESTATION_ADDRESS,
    abi: AUDIT_ATTESTATION_ABI,
    functionName: 'isInChallengeWindow',
    args: [auditId],
  });
}

// Fetch the last N audit events — bounded getLogs from DEPLOY_BLOCK_NUMBER
export async function fetchRecentAttestedEvents(limit = 20): Promise<AttestedEvent[]> {
  if (!isAuditContractDeployed) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const logs: any[] = await boundedGetLogs({
    address: AUDIT_ATTESTATION_ADDRESS,
    event: {
      type: 'event',
      name: 'Attested',
      inputs: [
        { name: 'auditId', type: 'uint256', indexed: true },
        { name: 'targetHash', type: 'bytes32', indexed: true },
        { name: 'agentId', type: 'uint256', indexed: true },
        { name: 'riskScore', type: 'uint8', indexed: false },
        { name: 'pocRoot', type: 'bytes32', indexed: false },
        { name: 'auditor', type: 'address', indexed: false },
        { name: 'stakedRep', type: 'uint256', indexed: false },
      ],
    },
    fromBlock: DEPLOY_BLOCK_NUMBER > 0n ? DEPLOY_BLOCK_NUMBER : undefined,
  });

  return logs
    .slice(-limit)
    .reverse()
    .map((log) => {
      const args = log.args as {
        auditId: bigint;
        targetHash: `0x${string}`;
        agentId: bigint;
        riskScore: number;
        pocRoot: `0x${string}`;
        auditor: `0x${string}`;
        stakedRep: bigint;
      };
      return {
        auditId: args.auditId,
        targetHash: args.targetHash,
        agentId: args.agentId,
        riskScore: args.riskScore,
        pocRoot: args.pocRoot,
        auditor: args.auditor,
        stakedRep: args.stakedRep,
        txHash: (log.transactionHash as `0x${string}` | null) ?? '0x',
        blockNumber: (log.blockNumber as bigint | null) ?? 0n,
      };
    });
}

// ── Gas Attestation reads ─────────────────────────────────────────────────────

export async function fetchGasRecord(recordId: bigint): Promise<GasRecord> {
  if (!isGasContractDeployed) {
    throw new Error('GasAttestation contract is not deployed yet. Set NEXT_PUBLIC_GAS_ATTESTATION_ADDR in .env.local.');
  }
  const client = getPublicClient();
  const raw = await client.readContract({
    address: GAS_ATTESTATION_ADDRESS,
    abi: GAS_ATTESTATION_ABI,
    functionName: 'getRecord',
    args: [recordId],
  });
  return raw as unknown as GasRecord;
}

export async function fetchGasRecordIds(auditBatchId: `0x${string}`): Promise<readonly bigint[]> {
  if (!isGasContractDeployed) return [];
  const client = getPublicClient();
  return client.readContract({
    address: GAS_ATTESTATION_ADDRESS,
    abi: GAS_ATTESTATION_ABI,
    functionName: 'getAuditGasRecords',
    args: [auditBatchId],
  });
}

export async function fetchTotalSavedMNT(auditBatchId: `0x${string}`): Promise<bigint> {
  if (!isGasContractDeployed) return 0n;
  const client = getPublicClient();
  return client.readContract({
    address: GAS_ATTESTATION_ADDRESS,
    abi: GAS_ATTESTATION_ABI,
    functionName: 'totalSavedMNT',
    args: [auditBatchId],
  });
}

export async function fetchGasBenchmarkEvents(limit = 50): Promise<
  {
    recordId: bigint;
    contractHash: `0x${string}`;
    ruleId: string;
    originalGas: bigint;
    optimizedGas: bigint;
    savedMNT: bigint;
    daLayers: bigint;
    benchmarker: `0x${string}`;
    txHash: `0x${string}`;
    blockNumber: bigint;
  }[]
> {
  if (!isGasContractDeployed) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const logs: any[] = await boundedGetLogs({
    address: GAS_ATTESTATION_ADDRESS,
    event: {
      type: 'event',
      name: 'GasBenchmarked',
      inputs: [
        { name: 'recordId', type: 'uint256', indexed: true },
        { name: 'contractHash', type: 'bytes32', indexed: true },
        { name: 'ruleId', type: 'string', indexed: false },
        { name: 'originalGas', type: 'uint256', indexed: false },
        { name: 'optimizedGas', type: 'uint256', indexed: false },
        { name: 'savedMNT', type: 'uint256', indexed: false },
        { name: 'daLayers', type: 'uint256', indexed: false },
        { name: 'benchmarker', type: 'address', indexed: false },
      ],
    },
    fromBlock: DEPLOY_BLOCK_NUMBER > 0n ? DEPLOY_BLOCK_NUMBER : undefined,
  });

  return logs
    .slice(-limit)
    .reverse()
    .map((log) => {
      const args = log.args as {
        recordId: bigint;
        contractHash: `0x${string}`;
        ruleId: string;
        originalGas: bigint;
        optimizedGas: bigint;
        savedMNT: bigint;
        daLayers: bigint;
        benchmarker: `0x${string}`;
      };
      return {
        ...args,
        txHash: (log.transactionHash as `0x${string}` | null) ?? '0x',
        blockNumber: (log.blockNumber as bigint | null) ?? 0n,
      };
    });
}

// ── ERC-8004 reads ────────────────────────────────────────────────────────────

export async function fetchAgentIsRegistered(agentId: bigint): Promise<boolean> {
  if (!isIdentityRegistryDeployed) return false;
  const client = getPublicClient();
  try {
    return await client.readContract({
      address: IDENTITY_REGISTRY_ADDRESS,
      abi: IDENTITY_REGISTRY_ABI,
      functionName: 'isRegistered',
      args: [agentId],
    });
  } catch {
    // Registry may not be deployed on testnet; return false gracefully
    return false;
  }
}

export async function fetchAgentWallet(agentId: bigint): Promise<`0x${string}`> {
  if (!isIdentityRegistryDeployed) return '0x0000000000000000000000000000000000000000';
  const client = getPublicClient();
  return client.readContract({
    address: IDENTITY_REGISTRY_ADDRESS,
    abi: IDENTITY_REGISTRY_ABI,
    functionName: 'getAgentWallet',
    args: [agentId],
  });
}

export async function fetchAgentMetadataURI(agentId: bigint): Promise<string> {
  if (!isIdentityRegistryDeployed) return '';
  const client = getPublicClient();
  return client.readContract({
    address: IDENTITY_REGISTRY_ADDRESS,
    abi: IDENTITY_REGISTRY_ABI,
    functionName: 'metadataURI',
    args: [agentId],
  });
}

export async function fetchReputationScore(agentId: bigint): Promise<bigint> {
  if (!isReputationRegistryDeployed) return 0n;
  const client = getPublicClient();
  try {
    const score = await client.readContract({
      address: REPUTATION_REGISTRY_ADDRESS,
      abi: REPUTATION_REGISTRY_ABI,
      functionName: 'getScore',
      args: [agentId],
    });
    return score as bigint;
  } catch {
    return 0n;
  }
}

export async function fetchFeedbackCount(agentId: bigint): Promise<bigint> {
  if (!isReputationRegistryDeployed) return 0n;
  const client = getPublicClient();
  try {
    return await client.readContract({
      address: REPUTATION_REGISTRY_ADDRESS,
      abi: REPUTATION_REGISTRY_ABI,
      functionName: 'getFeedbackCount',
      args: [agentId],
    });
  } catch {
    return 0n;
  }
}

// Fetch reputation FeedbackGiven events for an agent (bounded)
export async function fetchRepFeedbackEvents(agentId: bigint, limit = 30): Promise<RepFeedbackEvent[]> {
  if (!isReputationRegistryDeployed) return [];
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const logs: any[] = await boundedGetLogs({
      address: REPUTATION_REGISTRY_ADDRESS,
      event: {
        type: 'event',
        name: 'FeedbackGiven',
        inputs: [
          { name: 'agentId', type: 'uint256', indexed: true },
          { name: 'reviewer', type: 'address', indexed: true },
          { name: 'score', type: 'int256', indexed: false },
          { name: 'tag', type: 'string', indexed: false },
        ],
      },
      args: { agentId },
      fromBlock: DEPLOY_BLOCK_NUMBER > 0n ? DEPLOY_BLOCK_NUMBER : undefined,
    });

    return logs
      .slice(-limit)
      .reverse()
      .map((log) => {
        const args = log.args as {
          agentId: bigint;
          reviewer: `0x${string}`;
          score: bigint;
          tag: string;
        };
        return {
          agentId: args.agentId,
          reviewer: args.reviewer,
          score: args.score,
          tag: args.tag,
          txHash: (log.transactionHash as `0x${string}` | null) ?? '0x',
          blockNumber: (log.blockNumber as bigint | null) ?? 0n,
        };
      });
  } catch {
    return [];
  }
}

// ── RedTeamArena reads ─────────────────────────────────────────────────────────

export async function fetchRedTeamBountyCount(): Promise<bigint> {
  if (!isRedTeamArenaDeployed) return 0n;
  const client = getPublicClient();
  return client.readContract({
    address: RED_TEAM_ARENA_ADDRESS,
    abi: RED_TEAM_ARENA_ABI,
    functionName: 'bountyCount',
  });
}

export async function fetchRedTeamSlashedPool(): Promise<bigint> {
  if (!isRedTeamArenaDeployed) return 0n;
  const client = getPublicClient();
  return client.readContract({
    address: RED_TEAM_ARENA_ADDRESS,
    abi: RED_TEAM_ARENA_ABI,
    functionName: 'slashedPool',
  });
}

export async function fetchRedTeamMinStake(): Promise<bigint> {
  if (!isRedTeamArenaDeployed) return 0n;
  const client = getPublicClient();
  return client.readContract({
    address: RED_TEAM_ARENA_ADDRESS,
    abi: RED_TEAM_ARENA_ABI,
    functionName: 'minStake',
  });
}

export async function fetchRedTeamBounty(bountyId: bigint): Promise<RedTeamBounty> {
  if (!isRedTeamArenaDeployed) {
    throw new Error('RedTeamArena is not deployed. Set NEXT_PUBLIC_RED_TEAM_ARENA_ADDR.');
  }
  const client = getPublicClient();
  const raw = (await client.readContract({
    address: RED_TEAM_ARENA_ADDRESS,
    abi: RED_TEAM_ARENA_ABI,
    functionName: 'getBounty',
    args: [bountyId],
  })) as Omit<RedTeamBounty, 'bountyId'>;
  return { bountyId, ...raw };
}

/** Fetch every bounty 1..bountyCount, newest first. Bounded by the on-chain count. */
export async function fetchAllRedTeamBounties(): Promise<RedTeamBounty[]> {
  const count = await fetchRedTeamBountyCount();
  if (count === 0n) return [];
  const ids: bigint[] = [];
  for (let i = count; i >= 1n; i -= 1n) ids.push(i);
  const bounties = await Promise.all(ids.map((id) => fetchRedTeamBounty(id)));
  return bounties;
}

export async function fetchRedTeamAuditExploits(auditId: bigint): Promise<readonly bigint[]> {
  if (!isRedTeamArenaDeployed) return [];
  const client = getPublicClient();
  return client.readContract({
    address: RED_TEAM_ARENA_ADDRESS,
    abi: RED_TEAM_ARENA_ABI,
    functionName: 'getAuditExploits',
    args: [auditId],
  });
}

/**
 * Fetch the red-team event feed (staked / confirmed / false-positive), newest first.
 * Bounded getLogs from the RedTeamArena deploy block.
 */
export async function fetchRedTeamEvents(limit = 40): Promise<RedTeamEvent[]> {
  if (!isRedTeamArenaDeployed) return [];
  const from = RED_TEAM_DEPLOY_BLOCK_NUMBER > 0n ? RED_TEAM_DEPLOY_BLOCK_NUMBER : undefined;

  const stakedAbi = {
    type: 'event',
    name: 'ExploitStaked',
    inputs: [
      { name: 'bountyId', type: 'uint256', indexed: true },
      { name: 'auditId', type: 'uint256', indexed: true },
      { name: 'agentId', type: 'uint256', indexed: true },
      { name: 'redTeamer', type: 'address', indexed: false },
      { name: 'pocLeaf', type: 'bytes32', indexed: false },
      { name: 'stake', type: 'uint256', indexed: false },
      { name: 'claimedGas', type: 'uint256', indexed: false },
    ],
  } as const;

  const confirmedAbi = {
    type: 'event',
    name: 'ExploitConfirmed',
    inputs: [
      { name: 'bountyId', type: 'uint256', indexed: true },
      { name: 'auditId', type: 'uint256', indexed: true },
      { name: 'agentId', type: 'uint256', indexed: true },
      { name: 'forkBlock', type: 'uint256', indexed: false },
      { name: 'gasUsedExploit', type: 'uint256', indexed: false },
      { name: 'safePathReverted', type: 'bool', indexed: false },
      { name: 'forkRunHash', type: 'bytes32', indexed: false },
      { name: 'verifier', type: 'address', indexed: false },
    ],
  } as const;

  const falsePositiveAbi = {
    type: 'event',
    name: 'ExploitFalsePositive',
    inputs: [
      { name: 'bountyId', type: 'uint256', indexed: true },
      { name: 'auditId', type: 'uint256', indexed: true },
      { name: 'agentId', type: 'uint256', indexed: true },
      { name: 'slashedStake', type: 'uint256', indexed: false },
      { name: 'forkRunHash', type: 'bytes32', indexed: false },
      { name: 'verifier', type: 'address', indexed: false },
    ],
  } as const;

  const [staked, confirmed, falsePos] = await Promise.all([
    boundedGetLogs({ address: RED_TEAM_ARENA_ADDRESS, event: stakedAbi, fromBlock: from }),
    boundedGetLogs({ address: RED_TEAM_ARENA_ADDRESS, event: confirmedAbi, fromBlock: from }),
    boundedGetLogs({ address: RED_TEAM_ARENA_ADDRESS, event: falsePositiveAbi, fromBlock: from }),
  ]);

  const events: RedTeamEvent[] = [];

  for (const log of staked) {
    const a = log.args as { bountyId: bigint; auditId: bigint; agentId: bigint; stake: bigint; claimedGas: bigint };
    events.push({
      kind: 'staked',
      bountyId: a.bountyId,
      auditId: a.auditId,
      agentId: a.agentId,
      stake: a.stake,
      claimedGas: a.claimedGas,
      txHash: (log.transactionHash as `0x${string}` | null) ?? '0x',
      blockNumber: (log.blockNumber as bigint | null) ?? 0n,
    });
  }
  for (const log of confirmed) {
    const a = log.args as {
      bountyId: bigint; auditId: bigint; agentId: bigint;
      forkBlock: bigint; gasUsedExploit: bigint; safePathReverted: boolean; forkRunHash: `0x${string}`;
    };
    events.push({
      kind: 'confirmed',
      bountyId: a.bountyId,
      auditId: a.auditId,
      agentId: a.agentId,
      forkBlock: a.forkBlock,
      gasUsedExploit: a.gasUsedExploit,
      safePathReverted: a.safePathReverted,
      forkRunHash: a.forkRunHash,
      txHash: (log.transactionHash as `0x${string}` | null) ?? '0x',
      blockNumber: (log.blockNumber as bigint | null) ?? 0n,
    });
  }
  for (const log of falsePos) {
    const a = log.args as { bountyId: bigint; auditId: bigint; agentId: bigint; slashedStake: bigint };
    events.push({
      kind: 'false-positive',
      bountyId: a.bountyId,
      auditId: a.auditId,
      agentId: a.agentId,
      slashedStake: a.slashedStake,
      txHash: (log.transactionHash as `0x${string}` | null) ?? '0x',
      blockNumber: (log.blockNumber as bigint | null) ?? 0n,
    });
  }

  return events
    .sort((x, y) => Number(y.blockNumber - x.blockNumber))
    .slice(0, limit);
}
