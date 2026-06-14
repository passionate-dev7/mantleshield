// Shared types for MantleShield frontend.

export type SeverityLevel = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';

// Maps on-chain uint8 severity values to human-readable labels
export const SEVERITY_LABELS: Record<number, SeverityLevel> = {
  4: 'CRITICAL',
  3: 'HIGH',
  2: 'MEDIUM',
  1: 'LOW',
  0: 'INFO',
};

// Map severity label to numeric for sorting
export const SEVERITY_ORDER: Record<SeverityLevel, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
  INFO: 4,
};

export const SEVERITY_COLORS: Record<SeverityLevel, string> = {
  CRITICAL: 'text-red-600 bg-red-50 border-red-200',
  HIGH: 'text-orange-600 bg-orange-50 border-orange-200',
  MEDIUM: 'text-yellow-700 bg-yellow-50 border-yellow-200',
  LOW: 'text-green-700 bg-green-50 border-green-200',
  INFO: 'text-blue-600 bg-blue-50 border-blue-200',
};

export const SEVERITY_DOT: Record<SeverityLevel, string> = {
  CRITICAL: 'bg-red-500',
  HIGH: 'bg-orange-500',
  MEDIUM: 'bg-yellow-500',
  LOW: 'bg-green-500',
  INFO: 'bg-blue-500',
};

export interface AuditRecord {
  targetHash: `0x${string}`;
  findingsURI: string;
  pocRoot: `0x${string}`;
  gasAttestationId: `0x${string}`;
  riskScore: number;
  agentId: bigint;
  stakedRep: bigint;
  timestamp: bigint;
  challenged: boolean;
  resolved: boolean;
  auditor: `0x${string}`;
  agentSignature: `0x${string}`;
}

export interface SignedFinding {
  findingId: `0x${string}`;
  severity: number;
  targetHash: `0x${string}`;
  rationale: string;
  nonce: bigint;
  signature: `0x${string}`;
}

export interface GasRecord {
  contractHash: `0x${string}`;
  suggestion: string;
  originalGas: bigint;
  optimizedGas: bigint;
  savedBytes: bigint;
  savedMNT: bigint;
  mntPer1000Calls: bigint;
  daLayers: bigint;
  gasPrice: bigint;
  timestamp: bigint;
  benchmarker: `0x${string}`;
  originalTxHash: `0x${string}`;
  optimizedTxHash: `0x${string}`;
  ruleId: string;
}

export interface AttestedEvent {
  auditId: bigint;
  targetHash: `0x${string}`;
  agentId: bigint;
  riskScore: number;
  pocRoot: `0x${string}`;
  auditor: `0x${string}`;
  stakedRep: bigint;
  txHash: `0x${string}`;
  blockNumber: bigint;
}

export interface RepFeedbackEvent {
  agentId: bigint;
  reviewer: `0x${string}`;
  score: bigint;
  tag: string;
  txHash: `0x${string}`;
  blockNumber: bigint;
}

// ── RedTeamArena ───────────────────────────────────────────────────────────────

export type RedTeamStatus = 'None' | 'Staked' | 'Confirmed' | 'FalsePositive';

export const RED_TEAM_STATUS_LABELS: Record<number, RedTeamStatus> = {
  0: 'None',
  1: 'Staked',
  2: 'Confirmed',
  3: 'FalsePositive',
};

export interface RedTeamBounty {
  bountyId: bigint;
  auditId: bigint;
  targetHash: `0x${string}`;
  pocLeaf: `0x${string}`;
  agentId: bigint;
  redTeamer: `0x${string}`;
  stake: bigint;
  claimedGas: bigint;
  nonce: bigint;
  status: number; // 0 None, 1 Staked, 2 Confirmed, 3 FalsePositive
  forkBlock: bigint;
  gasUsedExploit: bigint;
  safePathReverted: boolean;
  forkRunHash: `0x${string}`;
  verifier: `0x${string}`;
  verdictTimestamp: bigint;
}

export interface RedTeamEvent {
  kind: 'staked' | 'confirmed' | 'false-positive';
  bountyId: bigint;
  auditId: bigint;
  agentId: bigint;
  forkBlock?: bigint;
  gasUsedExploit?: bigint;
  safePathReverted?: boolean;
  forkRunHash?: `0x${string}`;
  slashedStake?: bigint;
  claimedGas?: bigint;
  stake?: bigint;
  txHash: `0x${string}`;
  blockNumber: bigint;
}

// Off-chain report structure fetched from IPFS findingsURI
export interface IpfsReport {
  auditId?: string;
  targetHash: string;
  findings: IpfsFinding[];
  riskScore: number;
  timestamp: string;
  agentId: string;
  pocFiles?: Record<string, string>; // findingId -> PoC file content
}

export interface IpfsFinding {
  id: string;
  severity: SeverityLevel;
  category: string;
  title: string;
  line?: number;
  snippet?: string;
  rationale: string;
  suggestion: string;
  mantleSpecific: boolean;
  /** Filename of the generated PoC test (e.g. test_PoC_reentrancy.t.sol). NOT base64. */
  pocFile?: string;
  /** Base64-encoded content of the PoC .t.sol test file. Decode with atob() to download. */
  pocContent?: string;
  pocForgeCommand?: string;
  reasoning_trace?: string;
}
