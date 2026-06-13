/**
 * MantleShield shared type definitions
 */

export type Severity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'INFO';

export interface Finding {
  id: string;                     // keccak256 of (auditTarget + index)
  severity: Severity;
  category: string;               // e.g. "reentrancy", "gas", "access-control"
  line: number;
  endLine?: number;
  snippet: string;                // relevant source lines
  rationale: string;              // why this is a finding
  suggestion: string;             // how to fix
  mantleSpecific: boolean;        // true if Mantle/EigenDA-specific rule
  ruleId?: string;                // gas rule ID e.g. "G-03" or "DA-01"
  estimatedSavedBytes?: number;   // calldata/DA bytes saved, from the rule detector
  estimatedDaLayers?: number;     // EigenDA batch layers impacted (1-4), from the rule detector
  pocGenerated?: boolean;
  pocFile?: string;               // filename of generated PoC test
  pocHash?: `0x${string}`;        // keccak256 of PoC file content
  reasoningTrace?: string;        // LLM chain-of-thought
}

export interface GasBenchmarkResult {
  ruleId: string;
  suggestion: string;
  originalGas: bigint;
  optimizedGas: bigint;
  savedBytes: number;
  savedMNT: bigint;               // in wei-equivalent MNT
  mntPer1000Calls: bigint;
  daLayers: number;
  gasPrice: bigint;
  originalTxHash: `0x${string}`;
  optimizedTxHash: `0x${string}`;
  recordId?: bigint;              // on-chain GasAttestation record ID
}

export interface AuditReport {
  targetHash: `0x${string}`;      // keccak256 of source or deployed address
  target: string;                  // original source code or address
  findings: Finding[];
  riskScore: number;              // 0-100
  timestamp: number;
  agentId: bigint;
  findingsURI?: string;           // IPFS CID after pinning
  pocRoot?: `0x${string}`;        // Merkle root of PoC file hashes
  gasAttestationId?: `0x${string}`;
  onChainAuditId?: bigint;
  attestationTxHash?: `0x${string}`;
  gasResults?: GasBenchmarkResult[];
}

export interface SlitherFinding {
  check: string;
  impact: string;                 // "High" | "Medium" | "Low" | "Informational"
  confidence: string;
  elements: Array<{
    type: string;
    name: string;
    source_mapping?: {
      start: number;
      length: number;
      filename_relative?: string;
      lines?: number[];
    };
  }>;
  description: string;
  markdown?: string;
}

export interface SlitherOutput {
  success: boolean;
  error?: string;
  results?: {
    detectors?: SlitherFinding[];
  };
}

export interface MantleGasRule {
  id: string;                     // e.g. "G-01", "DA-01"
  title: string;
  description: string;
  impact: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
  daImpact: boolean;
  detect: (source: string) => MantleRuleMatch[];
}

export interface MantleRuleMatch {
  ruleId: string;
  line: number;
  endLine?: number;
  snippet: string;
  estimatedSavedBytes?: number;
  estimatedDaLayers?: number;
}

export interface EIP712Domain {
  name: string;
  version: string;
  chainId: number;
  verifyingContract: `0x${string}`;
}

export interface SignedFindingInput {
  findingId: `0x${string}`;
  severity: number;               // SEV_* constants: 0=INFO,1=LOW,2=MEDIUM,3=HIGH,4=CRITICAL
  targetHash: `0x${string}`;
  rationale: string;
  nonce: bigint;
  signature: `0x${string}`;
}
