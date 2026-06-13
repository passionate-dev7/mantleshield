# MantleShield Implementation Phases

This document outlines the 7-phase rollout to take MantleShield from scaffolded monorepo to submitted production system. Each phase unlocks new judge signals and clears gating milestones.

---

## Phase 0: Foundation & De-risk (DONE — Today)

**Status**: ✅ Complete

**Deliverables**:
- [x] Monorepo scaffold (contracts/, agent/, web/, mcp/, action/)
- [x] Foundry + TypeScript + Next.js tooling configured
- [x] Core contract interfaces (AuditAttestation.sol, GasAttestation.sol)
- [x] Basic test suite for contracts
- [x] Frontend skeleton (page.tsx + styling)
- [x] Agent & MCP service stubs
- [x] Environment configuration (.env.example)
- [x] Git initialized, no secrets committed

**Risks Addressed**:
- ✅ ERC-8004 registries will be probed Day 1-2 (Phase 1)
- ✅ Mantle Sepolia RPC confirmed in .env.example
- ✅ Private keys handled via env vars, never hardcoded

**Next**: Phase 1 deployment

---

## Phase 1: Contract Deployment & ERC-8004 Registration (Day 2)

**Goal**: Clear qualification gate. Prove the AI function is callable on-chain.

**Deliverables**:

### 1.1 Deploy AuditAttestation.sol

```bash
cd contracts
forge create \
  --rpc-url https://rpc.sepolia.mantle.xyz \
  --private-key $AGENT_PRIVATE_KEY \
  src/AuditAttestation.sol:AuditAttestation \
  > deployment.json
```

- [ ] Contract deployed to Mantle Sepolia 5003
- [ ] Constructor args verified on block explorer
- [ ] Contract ABI is correct (attest, challenge, resolve, getRecord functions visible)
- [ ] Update README with deployed address

### 1.2 Deploy GasAttestation.sol

```bash
cd contracts
forge create \
  --rpc-url https://rpc.sepolia.mantle.xyz \
  --private-key $AGENT_PRIVATE_KEY \
  src/GasAttestation.sol:GasAttestation \
  > deployment.json
```

- [ ] Contract deployed to Mantle Sepolia 5003
- [ ] Both contracts verified on `sepolia.mantlescan.xyz`

### 1.3 Register as ERC-8004 Agent

```typescript
// agent/src/register-erc8004.ts (new file)
import { createPublicClient, createWalletClient } from 'viem';
import { mantleSepolia } from 'viem/chains';

// Interact with IdentityRegistry.register(name, description, ipfs_uri)
// Or use: npx create-8004-agent (if available)
```

- [ ] Identity Registry probed: check if 0x8004A169... exists on Sepolia
  - If present: call `register(name, description, registrationCID)`
  - If absent: CREATE2 deploy same bytecode
- [ ] Capture agentId from `Registered` event
- [ ] Pin registration file to IPFS:
  ```json
  {
    "type": "registration-v1",
    "name": "MantleShield",
    "description": "Mantle-native auditor with PoC generation and gas profiling",
    "services": [
      { "name": "A2A", "endpoint": "https://api.mantleshield.xyz/audit", "version": "1.0" },
      { "name": "MCP", "endpoint": "https://mcp.mantleshield.xyz/mcp", "version": "1.0" }
    ],
    "registrations": [
      {
        "agentId": <captured_id>,
        "agentRegistry": "eip155:5003:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432"
      }
    ]
  }
  ```
- [ ] agentId visible in frontend (hardcoded or fetched from contract)

### 1.4 Smoke Test on-chain

```bash
# Call attest directly via cast
cast send <AuditAttestation> \
  "attest(bytes32,string,bytes32,bytes32,uint8,uint256,uint256)" \
  0x$(echo -n "test_contract" | sha256sum | cut -d' ' -f1) \
  "Qm..." \
  0x$(echo -n "poc_hashes" | sha256sum | cut -d' ' -f1) \
  0x0 \
  50 \
  1 \
  10 \
  --rpc-url https://rpc.sepolia.mantle.xyz \
  --private-key $AGENT_PRIVATE_KEY
```

- [ ] Attested event emitted on-chain
- [ ] TX visible on https://sepolia.mantlescan.xyz
- [ ] auditId incremented to 1
- [ ] Record queryable via getRecord(1)

**Judge Signal Unlocked**: ✅ Technical 30% (contracts live on Mantle)

**Gating Requirement**: All items above must be complete before Phase 2 begins.

---

## Phase 2: Audit Pipeline (Day 3)

**Goal**: End-to-end audit pipeline from contract source → findings → on-chain attestation.

**Deliverables**:

### 2.1 Slither Integration

**File**: `agent/src/tools/slither-scan.ts`

```typescript
import { spawn } from 'child_process';
import { writeFileSync, unlinkSync } from 'fs';

export async function runSlither(sourceCode: string): Promise<Finding[]> {
  // 1. Write source to temp file
  const tempFile = `/tmp/audit_${Date.now()}.sol`;
  writeFileSync(tempFile, sourceCode);

  // 2. Run: slither <file> --json-file output.json
  const result = await new Promise((resolve, reject) => {
    const proc = spawn('slither', [tempFile, '--json-file', '/tmp/slither_output.json']);
    proc.on('exit', resolve);
    proc.on('error', reject);
  });

  // 3. Parse JSON, normalize to Finding[]
  const output = JSON.parse(fs.readFileSync('/tmp/slither_output.json', 'utf8'));
  const findings = normalizeSlitherOutput(output);

  // 4. Cleanup
  unlinkSync(tempFile);

  return findings;
}

function normalizeSlitherOutput(slitherJson: any): Finding[] {
  // Map Slither detectors to Finding schema
  return slitherJson.results.map(detector => ({
    id: detector.name,
    severity: mapSeverity(detector.impact),
    category: detector.check,
    line: detector.source_mapping?.lines?.[0] || 0,
    snippet: detector.description,
    rationale: detector.description,
    suggestion: 'Review and fix this issue',
    mantleSpecific: false,
  }));
}
```

- [ ] Slither subprocess works (test with `forge flatten` on a known contract)
- [ ] Output normalized to `Finding` schema
- [ ] Handles multi-file contracts (via `forge flatten`)
- [ ] Error handling: if Slither fails, returns `{ error: "...", findings: [] }`

### 2.2 Mantle Gas Rules Engine

**File**: `agent/src/tools/mantle-gas-review.ts`

```typescript
export async function runMantleGasRules(sourceCode: string): Promise<GasSuggestion[]> {
  const suggestions: GasSuggestion[] = [];

  // G-01..G-15: absorbed from mantle-audit-assistant
  if (sourceCode.includes('string public ')) {
    suggestions.push({
      ruleId: 'G-10',
      description: 'String public state vars cost more in calldata than IPFS hash',
      estimatedImpact: 'HIGH',
      daLayers: 2,
      suggestion: 'Replace with bytes32 or IPFS hash',
    });
  }

  // DA-01..DA-05: new EigenDA rules
  if (sourceCode.match(/emit.*Log\([a-zA-Z]+ large.*\)/)) {
    suggestions.push({
      ruleId: 'DA-01',
      description: 'Large event logging (> 1KB) can be optimized',
      estimatedImpact: 'MEDIUM',
      daLayers: 3,
      suggestion: 'Consider batching events or posting to EigenDA directly',
    });
  }

  return suggestions;
}
```

- [ ] All 20 rules (G-01..G-15, DA-01..DA-05) implemented
- [ ] Each rule has description + Mantle context
- [ ] Rules are auditable (listed in README)
- [ ] Attribution: comments link to `mantle-audit-assistant` for G-01..G-15

### 2.3 LLM Synthesis via OpenRouter

**File**: `agent/src/tools/llm-synthesize.ts`

```typescript
import OpenAI from 'openai';

export async function synthesizeFindings(
  slitherFindings: Finding[],
  gasRules: GasSuggestion[],
  sourceCode: string
): Promise<TriagedFinding[]> {
  const client = new OpenAI({
    baseURL: 'https://openrouter.ai/api/v1',
    apiKey: process.env.OPENROUTER_API_KEY,
    defaultHeaders: { 'HTTP-Referer': 'https://mantleshield.xyz' },
  });

  const systemPrompt = `You are a smart contract auditor for Mantle ZK rollup.
Mantle's gas model is inverted: L1 data posting dominates at ~90% of total cost.
Optimize for: minimal calldata, prefer storage, use custom errors.

For each finding:
1. Confirm it is real (not false positive)
2. Assign severity: CRITICAL > HIGH > MEDIUM > LOW > INFO
3. Add rationale (1-2 sentences)
4. Suggest fix with code example
5. Flag if Mantle changes the assessment`;

  const userPrompt = `
Contract findings from Slither:
${JSON.stringify(slitherFindings, null, 2)}

Mantle gas rule suggestions:
${JSON.stringify(gasRules, null, 2)}

Source code excerpt:
${sourceCode.slice(0, 2000)}...

Analyze and triage these findings for Mantle deployment.`;

  const response = await client.chat.completions.create({
    model: process.env.OPENROUTER_MODEL || 'anthropic/claude-opus-4-1',
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: userPrompt },
    ],
    temperature: 0.2,
    max_tokens: 4000,
  });

  // Parse response and extract structured findings
  const synthesized = parseAIResponse(response.choices[0].message.content || '');
  return synthesized;
}

function parseAIResponse(aiText: string): TriagedFinding[] {
  // Parse structured output from LLM
  // Expected format: JSON list of triaged findings
  // Fallback: if parsing fails, return empty findings
  try {
    const findings = JSON.parse(aiText);
    return findings;
  } catch {
    console.error('Failed to parse AI response, returning empty findings');
    return [];
  }
}
```

- [ ] OpenRouter API integration works
- [ ] Configuration via `OPENROUTER_API_KEY` + `OPENROUTER_MODEL` env vars
- [ ] No hardcoded API keys
- [ ] System prompt scopes to Mantle context
- [ ] Error handling: if API fails, returns empty findings (not hardcoded dummy data)
- [ ] Response parsing is robust (handles JSON + fallback)

### 2.4 EIP-712 Finding Signing

**File**: `agent/src/tools/eip712-sign.ts`

```typescript
import { createWalletClient, http } from 'viem';
import { mantleSepolia } from 'viem/chains';

export async function signFinding(finding: TriagedFinding): Promise<string> {
  const client = createWalletClient({
    chain: mantleSepolia,
    transport: http(),
  });

  const signature = await client.signTypedData({
    account: process.env.AGENT_PRIVATE_KEY,
    domain: {
      name: 'MantleShield',
      version: '1',
      chainId: 5003,
    },
    types: {
      Finding: [
        { name: 'id', type: 'string' },
        { name: 'severity', type: 'string' },
        { name: 'line', type: 'uint256' },
        { name: 'rationale', type: 'string' },
      ],
    },
    primaryType: 'Finding',
    message: {
      id: finding.id,
      severity: finding.severity,
      line: finding.line,
      rationale: finding.rationale,
    },
  });

  return signature;
}
```

- [ ] Each finding signed by agent wallet
- [ ] Signature included in IPFS report (Tier 2 feature)
- [ ] Verifiable without trusting LLM provider

### 2.5 IPFS Pinning

**File**: `agent/src/tools/ipfs-pin.ts`

```typescript
export async function pinReportToIPFS(report: AuditReport): Promise<string> {
  const reportJson = JSON.stringify(report);

  if (process.env.IPFS_PINNING_SERVICE === 'pinata') {
    const res = await axios.post('https://api.pinata.cloud/pinning/pinFileToIPFS', 
      { file: reportJson },
      { headers: { Authorization: `Bearer ${process.env.IPFS_PINNING_JWT}` } }
    );
    return res.data.IpfsHash; // "Qm..."
  } else if (process.env.IPFS_PINNING_SERVICE === 'web3storage') {
    // web3.storage implementation
  }
  throw new Error('No IPFS pinning service configured');
}
```

- [ ] IPFS pinning works (test with fixture JSON)
- [ ] Supports Pinata or web3.storage
- [ ] Returns CID (e.g., "QmXxxxx...")
- [ ] Report includes: targetHash, findings, pocRoot, gasAttestationId, agentId, timestamp, signatures

### 2.6 Wire Everything Together

**File**: `agent/src/audit.ts`

```typescript
export async function auditContract(sourceCode: string, agentId: number): Promise<AuditReport> {
  console.log('Starting audit...');

  // 1. Static analysis
  const slitherFindings = await runSlither(sourceCode);
  console.log(`Slither found ${slitherFindings.length} issues`);

  // 2. Mantle gas rules
  const gasSuggestions = await runMantleGasRules(sourceCode);
  console.log(`Gas rules found ${gasSuggestions.length} suggestions`);

  // 3. LLM synthesis
  const triaged = await synthesizeFindings(slitherFindings, gasSuggestions, sourceCode);
  console.log(`LLM triaged ${triaged.length} findings`);

  // 4. Sign findings
  const signed = await Promise.all(triaged.map(f => signFinding(f)));

  // 5. IPFS pin
  const report: AuditReport = {
    targetHash: keccak256(sourceCode),
    findings: triaged,
    signings: signed.map((sig, i) => ({ findingId: triaged[i].id, signature: sig })),
    gasRecords: [], // Populated in Phase 3
    riskScore: computeRiskScore(triaged),
    agentId,
    timestamp: Date.now(),
  };
  const findingsURI = await pinReportToIPFS(report);

  console.log(`Report pinned to IPFS: ${findingsURI}`);
  return report;
}
```

- [ ] Full pipeline runs end-to-end
- [ ] Tested with real Mantle contract (from Damn Vulnerable DeFi, redeployed on Sepolia)

**Judge Signal Unlocked**: ✅ Innovation 20% (Mantle-specific rules), ✅ Ecosystem Fit 20% (20 audit rules)

---

## Phase 3: Proof-of-Finding + Gas Profiler (Day 4)

**Goal**: Generate runnable PoC tests and measure real gas savings.

**Deliverables**:

### 3.1 PoC Generator

**File**: `agent/src/tools/poc-generator.ts`

```typescript
export async function generatePoC(finding: TriagedFinding, sourceCode: string): Promise<string> {
  if (finding.severity !== 'CRITICAL' && finding.severity !== 'HIGH') {
    return ''; // Skip LOW/INFO
  }

  const template = selectTemplate(finding.category); // reentrancy, overflow, etc.
  const filled = await fillTemplate(template, sourceCode, finding);

  // Validate: does test compile and run?
  const valid = await validatePoC(filled);
  if (!valid) {
    console.warn(`PoC for ${finding.id} failed validation, marking heuristic-only`);
    finding.pocExpected = false;
    return '';
  }

  return filled;
}

async function validatePoC(testCode: string): Promise<boolean> {
  // Write to temp file, run: forge test --match-contract PoC_*
  // Return true if test passes
}

function selectTemplate(category: string): string {
  const templates = {
    reentrancy: `
import "forge-std/Test.sol";
import "../src/Vulnerable.sol";

contract TestPoC_Reentrancy is Test {
    Vulnerable target;
    function setUp() public { target = new Vulnerable(); }
    function testReentrancy() public { /* TODO: exploit */ }
}`,
    // ... other templates
  };
  return templates[category] || templates.reentrancy;
}
```

- [ ] Templates for: reentrancy, overflow, access control, oracle manipulation, etc.
- [ ] LLM fills contract-specific state setup
- [ ] Tests compile and run on local Anvil fork
- [ ] Merkle root computed: `pocRoot = MerkleTree([keccak256(poc1), keccak256(poc2), ...]).root()`
- [ ] Failed PoCs downgraded to "heuristic-only" (flagged in UI)

### 3.2 Gas Profiler

**File**: `agent/src/tools/gas-profiler.ts`

```typescript
export async function profileGas(suggestions: GasSuggestion[]): Promise<GasRecord[]> {
  const records: GasRecord[] = [];

  for (const suggestion of suggestions) {
    // 1. Generate benchmarks
    const original = generateBenchmark(suggestion, 'original');
    const optimized = generateBenchmark(suggestion, 'optimized');

    // 2. Deploy both
    const origAddr = await deployBenchmark(original);
    const optAddr = await deployBenchmark(optimized);

    // 3. Measure gas
    const origGas = await measureGas(origAddr, suggestion);
    const optGas = await measureGas(optAddr, suggestion);

    // 4. Compute delta
    const gasSaved = origGas - optGas;
    const gasPrice = await getGasPrice(); // eth_gasPrice on Mantle
    const mntsaved = (gasSaved * gasPrice * 1000) / 1e18; // per 1000 calls

    // 5. Anchor on-chain
    const tx = await gasAttester.attest(
      contractHash,
      suggestion.description,
      origGas,
      optGas,
      0, // savedBytes (TBD: calldata diff)
      mntsaved,
      suggestion.daLayers
    );

    records.push({
      contractHash,
      suggestion: suggestion.description,
      originalGas: origGas,
      optimizedGas: optGas,
      savedMNT: mntsaved,
      txHash: tx.hash,
    });
  }

  return records;
}

function generateBenchmark(suggestion: GasSuggestion, variant: 'original' | 'optimized'): string {
  // Generate minimal Foundry contracts: Bench_Original_1.sol, Bench_Optimized_1.sol
  if (suggestion.ruleId === 'G-10') {
    if (variant === 'original') {
      return `contract BenchOriginal { string public sym = "LONGSTRINGVALUE"; }`;
    } else {
      return `contract BenchOptimized { bytes32 public sym = keccak256("LONGSTRINGVALUE"); }`;
    }
  }
  // ... other rules
}

async function deployBenchmark(code: string): Promise<string> {
  // forge create via viem client
  // return deployed address
}

async function measureGas(addr: string, suggestion: GasSuggestion): Promise<number> {
  // Call via forge test --gas-report
  // Extract gasUsed for this contract
}
```

- [ ] Benchmarks deploy to Mantle Sepolia
- [ ] Gas measured via actual TX execution
- [ ] On-chain record anchored in `GasAttestation.sol`
- [ ] TX hashes visible on explorer (proof of measurement)

### 3.3 Link PoC + Gas into Main Attestation

```typescript
// In audit.ts, after PoC + gas profiler complete:
const pocRoot = computeMerkleRoot(pocFiles);
const gasAttestationId = await linkGasRecords(gasRecords);

const auditTx = await auditAttester.attest(
  targetHash,
  findingsURI,
  pocRoot,
  gasAttestationId,
  riskScore,
  agentId,
  FINDING_STAKE // reputation staked per audit
);
```

- [ ] `pocRoot` is Merkle root of all PoC test file hashes
- [ ] `gasAttestationId` links to batch of `GasRecord`s
- [ ] Both on-chain and immutable

**Judge Signal Unlocked**: ✅ Innovation (PoC Merkle root + measured gas), ✅ Technical (runnable tests + on-chain measurement)

---

## Phase 4: Frontend (Day 5)

**Goal**: User-facing interface for submitting audits and viewing results.

**Deliverables**:

### 4.1 Audit Form

**File**: `web/app/page.tsx` (enhance)

```typescript
'use client';

import { useState } from 'react';

export default function AuditPage() {
  const [sourceCode, setSourceCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [auditId, setAuditId] = useState<number | null>(null);

  const handleSubmit = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceCode }),
      });
      const result = await res.json();
      setAuditId(result.auditId);
    } catch (error) {
      console.error(error);
    } finally {
      setLoading(false);
    }
  };

  return <div>/* render form + results */</div>;
}
```

- [ ] Form accepts contract source code (large textarea)
- [ ] Submit triggers `POST /api/audit` call to agent service
- [ ] Loading spinner while agent processes

### 4.2 Report Viewer

**File**: `web/app/report/[auditId]/page.tsx` (new)

- [ ] Fetch audit record from `AuditAttestation.getRecord(auditId)`
- [ ] Fetch IPFS report (`findingsURI`)
- [ ] Render findings grouped by severity (CRITICAL first)
- [ ] Each finding shows: severity badge, line number, category, rationale, suggested fix
- [ ] Copy-to-clipboard buttons for MantleScan links

### 4.3 PoC Section

- [ ] Per finding (CRITICAL/HIGH): "Download PoC Test" button
- [ ] Shows: `forge test --fork-url https://rpc.sepolia.mantle.xyz --match-contract PoC_<findingId>`
- [ ] Copy command to clipboard
- [ ] Link to IPFS (`findingsURI`) for full test files

### 4.4 Gas Delta Table

**File**: `web/components/GasDeltaTable.tsx` (new)

```typescript
export function GasDeltaTable({ gasRecords }: { gasRecords: GasRecord[] }) {
  return (
    <table className="w-full">
      <thead>
        <tr>
          <th>Optimization Suggestion</th>
          <th>Original Gas</th>
          <th>Optimized Gas</th>
          <th>Saved MNT (per 1000 calls)</th>
          <th>DA Layers</th>
          <th>TX Link</th>
        </tr>
      </thead>
      <tbody>
        {gasRecords.map(rec => (
          <tr key={rec.txHash}>
            <td>{rec.suggestion}</td>
            <td>{rec.originalGas.toLocaleString()}</td>
            <td>{rec.optimizedGas.toLocaleString()}</td>
            <td className="font-bold text-green-600">{rec.savedMNT.toFixed(4)} MNT</td>
            <td>{rec.daLayers}</td>
            <td><a href={`https://sepolia.mantlescan.xyz/tx/${rec.txHash}`} target="_blank">Explorer</a></td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
```

- [ ] Before/after gas columns
- [ ] MNT savings highlighted
- [ ] Link to on-chain TX proving measurement

### 4.5 ERC-8004 Agent Card

**File**: `web/components/AgentCard.tsx` (new)

- [ ] Display agent identity (agentId, name)
- [ ] Reputation score from `ReputationRegistry.getReputation(agentId)`
- [ ] Audit count from `AuditAttestation` events
- [ ] Link to ERC-8004 identity contract
- [ ] (Optional) Challenge & feedback buttons

### 4.6 Wallet Connect

- [ ] `wagmi` + `ConnectButton` for wallet connection
- [ ] Enable: challenge findings, submit feedback (Phase 6)

### 4.7 Deployment to Vercel

```bash
cd web
npm run build  # Must succeed with no errors
vercel deploy --prod
```

- [ ] Frontend live at public URL (e.g., https://mantleshield.vercel.app)
- [ ] Connects to agent service API endpoint
- [ ] Mobile responsive (no horizontal scroll)

**Judge Signal Unlocked**: ✅ UX 10% (low friction, mobile responsive)

---

## Phase 5: GitHub Action + MCP Server (Day 6)

**Goal**: CI/CD integration and agent-native tool exposure.

**Deliverables**:

### 5.1 GitHub Action Implementation

**File**: `action/action.js` (new) or shell script

```bash
#!/bin/bash
set -e

CONTRACT_PATH="${INPUT_CONTRACT_PATH:-.}"
API_ENDPOINT="${INPUT_API_ENDPOINT:-https://api.mantleshield.xyz}"
SEVERITY_THRESHOLD="${INPUT_SEVERITY_THRESHOLD:-HIGH}"

# Find Solidity files
CONTRACTS=$(find "$CONTRACT_PATH" -name "*.sol" | head -5)

for contract in $CONTRACTS; do
  echo "Auditing $contract..."
  
  # Call MantleShield API
  RESULT=$(curl -s -X POST "$API_ENDPOINT/audit" \
    -H "Content-Type: application/json" \
    -d @<(cat "$contract"))
  
  # Extract findings
  FINDINGS=$(echo "$RESULT" | jq '.findings | length')
  RISK=$(echo "$RESULT" | jq '.riskScore')
  
  echo "## MantleShield Audit Results" >> $GITHUB_STEP_SUMMARY
  echo "- Findings: $FINDINGS" >> $GITHUB_STEP_SUMMARY
  echo "- Risk Score: $RISK/100" >> $GITHUB_STEP_SUMMARY
done
```

- [ ] Action reads contracts from repository
- [ ] Calls MantleShield audit API
- [ ] Posts PR comment with findings table + gas delta table
- [ ] Fails PR if findings >= severity threshold
- [ ] Example YAML in README

### 5.2 MCP Server Implementation

**File**: `mcp/src/server.ts` (enhance)

```typescript
import Anthropic from '@anthropic-ai/sdk';

const client = new Anthropic();

const tools = [
  {
    name: 'audit_contract',
    description: 'Audit a Solidity contract',
    input_schema: {
      type: 'object',
      properties: {
        sourceCode: { type: 'string' },
        riskProfile: { type: 'string', enum: ['conservative', 'balanced', 'aggressive'] },
      },
      required: ['sourceCode'],
    },
  },
  // ... other 4 tools
];

async function handleMCPCall(toolName: string, toolInput: any) {
  if (toolName === 'audit_contract') {
    // Call agent service
    const response = await fetch(`${process.env.AGENT_API_URL}/audit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourceCode: toolInput.sourceCode }),
    });
    return response.json();
  }
  // ... other tools
}
```

- [ ] MCP server exposes 5 tools (audit, gas_profile, get_attestation, challenge, get_reputation)
- [ ] Full JSON schemas for each tool
- [ ] Runnable via `node dist/server.js`
- [ ] Integrable with Claude Code, Cursor, Windsurf

### 5.3 CLI Tool (Bonus)

```bash
#!/usr/bin/env node
// bin/mantleshield

const yargs = require('yargs');

yargs
  .command('audit <file>', 'Audit a contract', (yargs) => {}, (argv) => {
    // Call agent service, print results
  })
  .command('gas-profile <file>', 'Profile gas optimizations', ...)
  .command('show <auditId>', 'Show audit record', ...)
  .command('challenge <auditId> <evidence>', 'Challenge a finding', ...)
  .argv;
```

- [ ] CLI binary in PATH: `mantleshield audit MyContract.sol`

**Judge Signal Unlocked**: ✅ Business 20% (CI/CD GTM, MCP composability)

---

## Phase 6: Reputation Staking & Challenge Mechanism (Day 6-7)

**Goal**: Make reputation economically meaningful.

**Deliverables**:

### 6.1 Wire Staking into Attestation

**File**: `contracts/src/AuditAttestation.sol` (update)

- [ ] `attest` function accepts `stakedRep` parameter
- [ ] Amount is > 0 for CRITICAL/HIGH findings
- [ ] Stored in `AuditRecord.stakedRep`

### 6.2 Challenge + Resolution Flow

**File**: `contracts/src/AuditAttestation.sol` (update)

- [ ] `challengeFinding(auditId, evidenceHash)` emits `Challenged` event
- [ ] 7-day window enforced
- [ ] Only adjudicator can `resolveChallenge(auditId, upheld)`
- [ ] If `upheld = false`: call `ReputationRegistry.giveFeedback(agentId, -stakedRep, ...)`

### 6.3 Adjudicator Agent (Second Identity)

- [ ] Create second ERC-8004 agent ID for challenge adjudication
- [ ] Can be called via governance or automated dispute oracle

### 6.4 Frontend Challenge UI

**File**: `web/components/ChallengeButton.tsx` (new)

- [ ] Per finding: "Challenge" button
- [ ] Opens modal to submit evidence (hash)
- [ ] Calls `AuditAttestation.challengeFinding` via wagmi
- [ ] Confirms challenge on-chain

**Judge Signal Unlocked**: ✅ Innovation (reputation staking with auto-slash)

---

## Phase 7: Polish & Submission (Day 7)

**Goal**: Final quality pass and DoraHacks submission.

**Deliverables**:

### 7.1 Demo Video

**Script** (4 minutes):
1. Opening (30s): Show vulnerable contract, problem statement
2. Paste audit (60s): Contract into frontend, click submit, findings render
3. PoC proof (60s): Download test, run `forge test`, passes
4. Gas delta (60s): Show table, MNT savings, Explorer link
5. ERC-8004 identity (30s): Agent card, reputation
6. Closing (30s): Show GitHub Action YAML, MCP endpoint

- [ ] Video recorded and uploaded to YouTube
- [ ] Link in SUBMISSION.md
- [ ] >= 240 seconds (4 minutes)
- [ ] Shows end-to-end workflow

### 7.2 README Polish

- [ ] One-line pitch at top
- [ ] "Why MantleShield" section
- [ ] Architecture diagram (ASCII or image)
- [ ] Quick start (3 steps)
- [ ] Features table (Tier 1/2/3)
- [ ] Deployed contracts with addresses (TBD markers OK)
- [ ] Environment variables documented
- [ ] All paths are relative (no ./...)

### 7.3 ARCHITECTURE.md Complete

- [ ] Component-by-component breakdown
- [ ] Data flow example
- [ ] Mantle integration specifics
- [ ] Gas profiler methodology
- [ ] Security considerations

### 7.4 SUBMISSION.md Checklist

- [ ] All qualification gate items listed
- [ ] Rubric coverage mapped (30/20/20/20/10 breakdown)
- [ ] Judge-specific signals identified
- [ ] Red flags outlined
- [ ] Success criteria (minimum/strong/excellent)

### 7.5 Code Quality

```bash
# Contracts
cd contracts && forge test  # All tests pass

# Agent & MCP
npm run type-check --workspace agent
npm run type-check --workspace mcp

# Frontend
cd web && npm run type-check && npm run build
```

- [ ] TypeScript compiles with no errors
- [ ] Foundry tests pass
- [ ] Next.js build succeeds
- [ ] No secrets in git history (run `git log -p | grep -i private_key`)

### 7.6 GitHub Cleanup

```bash
git log --oneline | head -20  # Commits are meaningful, not "wip" or "test"
git branch -a  # Only main/master, no random feature branches
```

- [ ] Commits have clear messages
- [ ] No merge conflicts in README
- [ ] .gitignore prevents accidental secret commits

### 7.7 DoraHacks Submission

Fill out form:
- Project name: MantleShield
- Track: 5 — AI DevTools
- Deployed contracts: ✅ (addresses filled in)
- Frontend: https://mantleshield.vercel.app
- Demo video: https://youtube.com/watch?v=...
- GitHub: https://github.com/...
- Abstract: (200-300 words, compelling)

- [ ] Form submitted before deadline
- [ ] All links valid and accessible
- [ ] Video >= 2 minutes
- [ ] Code open-source (MIT license)

---

## Critical Path to Win

**Mandatory** (clear gate):
- Phase 0: Foundation ✅
- Phase 1: Contracts deployed on Mantle → Real attestation TX ✅
- Phase 2: Audit pipeline end-to-end → IPFS report
- Phase 3: PoC + gas profiler → Runnable tests + on-chain measurement
- Phase 4: Frontend → Single-paste audit UX
- Phase 7: Demo video + submission

**Differentiators** (win Track 5 First):
- PoC Merkle root (Tier 2)
- Measured gas delta on-chain (Tier 2)
- Reputation staking (Tier 2)
- 20 Mantle-specific rules (Tier 1+)
- GitHub Action (Tier 2)
- MCP server (Tier 2)

**Moonshot** (Grand Champion contender):
- Multi-agent debate (Tier 3)
- Allora integration (Tier 3)
- x402 metering (Tier 3)

---

## Timeline Reality Check

| Phase | Days | Must Complete By | Status |
|-------|------|------------------|--------|
| 0 | 1 | Today | ✅ DONE |
| 1 | 2 | Day 2 | TBD |
| 2 | 3 | Day 3 | TBD |
| 3 | 4 | Day 4 | TBD |
| 4 | 5 | Day 5 | TBD |
| 5 | 6 | Day 6 | TBD |
| 6 | 6-7 | Day 6 or 7 | TBD |
| 7 | 7 | Day 7 before deadline | TBD |

**Buffer days**: 0. Timeline is tight. Prioritize Phase 1-4, consider Phase 5-6 as stretch.

---

**Last updated**: 2025-06-13

**Questions?** See ARCHITECTURE.md and PRD.
