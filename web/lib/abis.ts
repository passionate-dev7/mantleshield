// Typed ABIs for on-chain reads — `as const` ensures literal function name checking.
// ABI source: contracts/abis/AuditAttestation.json and GasAttestation.json

export const AUDIT_ATTESTATION_ABI = [
  {
    type: 'function',
    name: 'auditCount',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getRecord',
    inputs: [{ name: 'auditId', type: 'uint256' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'targetHash', type: 'bytes32' },
          { name: 'findingsURI', type: 'string' },
          { name: 'pocRoot', type: 'bytes32' },
          { name: 'gasAttestationId', type: 'bytes32' },
          { name: 'riskScore', type: 'uint8' },
          { name: 'agentId', type: 'uint256' },
          { name: 'stakedRep', type: 'uint256' },
          { name: 'timestamp', type: 'uint256' },
          { name: 'challenged', type: 'bool' },
          { name: 'resolved', type: 'bool' },
          { name: 'auditor', type: 'address' },
          { name: 'agentSignature', type: 'bytes' },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getFindings',
    inputs: [{ name: 'auditId', type: 'uint256' }],
    outputs: [
      {
        name: '',
        type: 'tuple[]',
        components: [
          { name: 'findingId', type: 'bytes32' },
          { name: 'severity', type: 'uint8' },
          { name: 'targetHash', type: 'bytes32' },
          { name: 'rationale', type: 'string' },
          { name: 'nonce', type: 'uint256' },
          { name: 'signature', type: 'bytes' },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'isChallenged',
    inputs: [{ name: 'auditId', type: 'uint256' }],
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'isInChallengeWindow',
    inputs: [{ name: 'auditId', type: 'uint256' }],
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'verifyPoC',
    inputs: [
      { name: 'auditId', type: 'uint256' },
      { name: 'leaf', type: 'bytes32' },
      { name: 'proof', type: 'bytes32[]' },
    ],
    outputs: [{ name: 'valid', type: 'bool' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'challengeFinding',
    inputs: [
      { name: 'auditId', type: 'uint256' },
      { name: 'evidenceHash', type: 'bytes32' },
    ],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'function',
    name: 'CHALLENGE_WINDOW',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'FINDING_STAKE',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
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
    anonymous: false,
  },
  {
    type: 'event',
    name: 'Challenged',
    inputs: [
      { name: 'auditId', type: 'uint256', indexed: true },
      { name: 'challenger', type: 'address', indexed: true },
      { name: 'evidenceHash', type: 'bytes32', indexed: false },
      { name: 'timestamp', type: 'uint256', indexed: false },
    ],
    anonymous: false,
  },
  {
    type: 'event',
    name: 'Resolved',
    inputs: [
      { name: 'auditId', type: 'uint256', indexed: true },
      { name: 'upheld', type: 'bool', indexed: false },
      { name: 'repDelta', type: 'int256', indexed: false },
      { name: 'adjudicator', type: 'address', indexed: false },
    ],
    anonymous: false,
  },
  {
    type: 'event',
    name: 'FindingRecorded',
    inputs: [
      { name: 'auditId', type: 'uint256', indexed: true },
      { name: 'findingId', type: 'bytes32', indexed: true },
      { name: 'severity', type: 'uint8', indexed: false },
    ],
    anonymous: false,
  },
] as const;

export const GAS_ATTESTATION_ABI = [
  {
    type: 'function',
    name: 'recordCount',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getRecord',
    inputs: [{ name: 'recordId', type: 'uint256' }],
    outputs: [
      {
        name: '',
        type: 'tuple',
        components: [
          { name: 'contractHash', type: 'bytes32' },
          { name: 'suggestion', type: 'string' },
          { name: 'originalGas', type: 'uint256' },
          { name: 'optimizedGas', type: 'uint256' },
          { name: 'savedBytes', type: 'uint256' },
          { name: 'savedMNT', type: 'uint256' },
          { name: 'mntPer1000Calls', type: 'uint256' },
          { name: 'daLayers', type: 'uint256' },
          { name: 'gasPrice', type: 'uint256' },
          { name: 'timestamp', type: 'uint256' },
          { name: 'benchmarker', type: 'address' },
          { name: 'originalTxHash', type: 'bytes32' },
          { name: 'optimizedTxHash', type: 'bytes32' },
          { name: 'ruleId', type: 'string' },
        ],
      },
    ],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getAuditGasRecords',
    inputs: [{ name: 'auditBatchId', type: 'bytes32' }],
    outputs: [{ name: '', type: 'uint256[]' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'totalSavedMNT',
    inputs: [{ name: 'auditBatchId', type: 'bytes32' }],
    outputs: [{ name: 'total', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'gasSaved',
    inputs: [{ name: 'recordId', type: 'uint256' }],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'eigenDAWeightedSaving',
    inputs: [{ name: 'recordId', type: 'uint256' }],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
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
    anonymous: false,
  },
] as const;

// ERC-8004 Identity Registry minimal ABI for on-chain reads
export const IDENTITY_REGISTRY_ABI = [
  {
    type: 'function',
    name: 'isRegistered',
    inputs: [{ name: 'agentId', type: 'uint256' }],
    outputs: [{ name: '', type: 'bool' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getAgentWallet',
    inputs: [{ name: 'agentId', type: 'uint256' }],
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'metadataURI',
    inputs: [{ name: 'agentId', type: 'uint256' }],
    outputs: [{ name: '', type: 'string' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'ownerOf',
    inputs: [{ name: 'agentId', type: 'uint256' }],
    outputs: [{ name: '', type: 'address' }],
    stateMutability: 'view',
  },
] as const;

// ERC-8004 Reputation Registry minimal ABI
export const REPUTATION_REGISTRY_ABI = [
  {
    type: 'function',
    name: 'getScore',
    inputs: [{ name: 'agentId', type: 'uint256' }],
    outputs: [{ name: '', type: 'int256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'getFeedbackCount',
    inputs: [{ name: 'agentId', type: 'uint256' }],
    outputs: [{ name: '', type: 'uint256' }],
    stateMutability: 'view',
  },
  {
    type: 'function',
    name: 'giveFeedback',
    inputs: [
      { name: 'agentId', type: 'uint256' },
      { name: 'score', type: 'int256' },
      { name: 'tag', type: 'string' },
      { name: 'endpoint', type: 'string' },
      { name: 'feedbackURI', type: 'string' },
      { name: 'feedbackHash', type: 'bytes32' },
    ],
    outputs: [],
    stateMutability: 'nonpayable',
  },
  {
    type: 'event',
    name: 'FeedbackGiven',
    inputs: [
      { name: 'agentId', type: 'uint256', indexed: true },
      { name: 'reviewer', type: 'address', indexed: true },
      { name: 'score', type: 'int256', indexed: false },
      { name: 'tag', type: 'string', indexed: false },
    ],
    anonymous: false,
  },
] as const;
