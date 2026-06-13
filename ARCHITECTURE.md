# MantleShield Architecture & Design

## System Overview

MantleShield is a **Mantle-native smart contract auditor** that combines static analysis, LLM reasoning, proof-of-finding generation, and verifiable on-chain attestation.

```
┌──────────────────────────────────────────┐
│  Input: Solidity Source or Address       │
└──────────────────────────────────────────┘
                    │
                    v
┌──────────────────────────────────────────┐
│  Static Analysis Engine (Slither)        │
│  + 20 Mantle-Specific Gas Rules          │
│  Output: Finding[] (severity, line, etc) │
└──────────────────────────────────────────┘
                    │
                    v
┌──────────────────────────────────────────┐
│  LLM Synthesis Layer (OpenRouter)        │
│  - De-duplicate findings                 │
│  - Triage severity                       │
│  - Add rationale & suggested fixes       │
│  - EIP-712 sign each finding             │
└──────────────────────────────────────────┘
                    │
        ┌───────────┴───────────┐
        │                       │
        v                       v
┌──────────────────┐   ┌──────────────────┐
│  PoC Generator   │   │  Gas Profiler    │
│  (CRITICAL/HIGH) │   │  (All Sugg'tions)│
│                  │   │                  │
│ Generates:       │   │ Deploys:         │
│ test_PoC_X.t.sol │   │ - Bench_Orig.sol │
│                  │   │ - Bench_Opt.sol  │
│ Creates          │   │                  │
│ pocRoot Merkle   │   │ Measures:        │
│ tree             │   │ - Gas delta      │
│                  │   │ - Saved bytes    │
│                  │   │ - MNT savings    │
└──────────────────┘   └──────────────────┘
        │                       │
        └───────────┬───────────┘
                    │
                    v
┌──────────────────────────────────────────┐
│  IPFS Pinning                            │
│  - Full JSON report                      │
│  - All PoC test files                    │
│  - Gas benchmark records                 │
│  Output: findingsURI, pocRoot            │
└──────────────────────────────────────────┘
                    │
                    v
┌──────────────────────────────────────────┐
│  On-Chain Attestation (Mantle Sepolia)   │
│  AuditAttestation.attest(...)            │
│  └─ Emits Attested event                 │
│  └─ Records: targetHash, pocRoot,        │
│     gasAttestationId, riskScore, agentId,│
│     stakedRep, timestamp                 │
│  GasAttestation.attest(...) for each     │
│  gas optimization suggestion             │
└──────────────────────────────────────────┘
                    │
                    v
┌──────────────────────────────────────────┐
│  Output: Audit Report + On-Chain Proof   │
│  - IPFS report hash (findingsURI)        │
│  - PoC Merkle root (pocRoot)             │
│  - Gas benchmark tx hashes               │
│  - Mantle Explorer links                 │
│  - ERC-8004 agentId & reputation         │
└──────────────────────────────────────────┘
```

---

## Component Details

### 1. Static Analysis Engine

**Location**: `agent/src/tools/slither-scan.ts` (Phase 2)

**Responsibility**: Invoke Slither as a Python subprocess, normalize output.

**Input**: Solidity source code (single file or multi-file flattened)

**Process**:
1. Write source to temp file
2. Run: `slither <file> --json-file output.json`
3. Parse JSON output
4. Normalize to `Finding` schema:
   ```typescript
   interface Finding {
     id: string;                    // unique ID per detector
     severity: 'CRITICAL'|...|'INFO';
     category: string;              // e.g., "reentrancy", "overflow"
     line: number;
     snippet: string;               // code excerpt
     rationale: string;             // why it matters
     suggestion: string;            // fix
     mantleSpecific: boolean;
   }
   ```

**Output**: `Finding[]`

**Mantle Rules Integration**:
- Import 15 rules from `mantle-audit-assistant` (MIT license)
- Add 5 new EigenDA rules (DA-01 through DA-05)
- Total: 20 Mantle-aware detectors

**Key Libraries**:
- Slither (Python subprocess)
- JSON parsing (Node built-in)

---

### 2. Mantle Gas Rules Engine

**Location**: `agent/src/tools/mantle-gas-review.ts` (Phase 2)

**Responsibility**: Apply Mantle-specific gas optimization rules.

**Rules** (total 20):
- **G-01 through G-15**: From `mantle-audit-assistant` (absorbed with attribution)
  - Example: G-10 "string public state vars cost more in calldata than IPFS hash"
  - Example: G-15 "calldata compression hints for EigenDA"
  
- **DA-01 through DA-05**: New EigenDA rules (original)
  - DA-01: Large event logging (> 1KB) → suggest EigenDA direct post
  - DA-02: Unbounded dynamic arrays → pagination patterns
  - DA-03: Repeated event data in loops → batch events
  - DA-04: Struct packing for DA cost reduction
  - DA-05: Dual storage+event writes → choose one path

**Process**:
1. Analyze contract bytecode/AST for patterns
2. For each rule match, emit a `GasSuggestion`:
   ```typescript
   interface GasSuggestion {
     ruleId: string;
     description: string;
     lineRef: number;
     estimatedImpact: 'HIGH' | 'MEDIUM' | 'LOW';
     daLayers: number;    // 1-4, EigenDA batch impact
     suggestion: string;
   }
   ```

**Output**: `GasSuggestion[]`

**Integration Point**:
- Results feed into LLM synthesis (Phase 2)
- Each suggestion becomes a candidate for gas profiling (Phase 3)

---

### 3. LLM Synthesis Layer

**Location**: `agent/src/tools/llm-synthesize.ts` (Phase 2)

**Responsibility**: Use OpenRouter API to reason about findings, triage severity, add context.

**System Prompt**:
```
You are a smart contract auditor specialized in Mantle optimistic rollup security.
Mantle's gas model is inverted: L1 data posting dominates at ~90% of cost.
Optimize for:
1. Minimal calldata posted to EigenDA
2. Prefer storage writes over calldata parameters
3. Use custom errors (4 bytes) not string reverts (40+ bytes)
4. Batch events to minimize DA blobs

For each finding:
- Confirm it is a real vulnerability (not false positive)
- Assign severity: CRITICAL (immediate risk), HIGH (major issue), MEDIUM, LOW, INFO
- Provide a brief rationale (1-2 sentences)
- Suggest a specific fix with code example
- Flag if Mantle-specific context changes the assessment
```

**Input**:
- `Finding[]` from Slither
- `GasSuggestion[]` from Mantle gas rules
- Contract source code (for context)

**Process**:
1. Format findings into OpenRouter API call
2. Request: model=`OPENROUTER_MODEL`, temperature=0.2 (low randomness)
3. Parse response to extract:
   - Deduplicated, triaged findings
   - Reasoning trace per finding
   - Suggested fixes with code examples
4. Sign each finding with EIP-712

**Output**:
```typescript
interface TriagedFinding extends Finding {
  reasoning: string;
  suggestedFixCode: string;
  pocTemplate: string;      // Foundry test template
  pocExpected: boolean;     // true if PoC should be generated
}
```

**Configuration**:
- `OPENROUTER_API_KEY` (env var)
- `OPENROUTER_MODEL` (env var, default: anthropic/claude-opus-4-1)
- `OPENROUTER_BASE_URL` = `https://openrouter.ai/api/v1`

**Key Rule**: Never hardcode API keys. Always read from env vars via `dotenv`.

---

### 4. Proof-of-Finding (PoC) Generator

**Location**: `agent/src/tools/poc-generator.ts` (Phase 3)

**Responsibility**: Generate runnable Foundry tests for CRITICAL/HIGH findings.

**Input**: `TriagedFinding[]` filtered by severity >= HIGH

**Process per finding**:
1. Select vulnerability template (reentrancy, overflow, access control, etc.)
2. Use LLM to fill template with contract-specific state setup
3. Generate Solidity test file: `test_PoC_<findingId>.t.sol`
4. Validate: run `forge test --match-contract PoC_<findingId>` on a local Anvil fork
5. If test passes: include in report, hash the file
6. If test fails: downgrade to "heuristic-only" finding, flag in UI

**Template Structure**:
```solidity
// test_PoC_Reentrancy.t.sol
import "forge-std/Test.sol";
import "../src/VulnerableContract.sol";

contract TestPoC_Reentrancy is Test {
    VulnerableContract target;

    function setUp() public {
        target = new VulnerableContract();
        // Setup state...
    }

    function testReentrancy() public {
        // Call vulnerable function
        // Should trigger the reentrancy
        // Assert state changed in unexpected way
    }
}
```

**Merkle Tree Construction**:
```typescript
// After all PoC files are generated:
const pocHashes = pocs.map(poc => keccak256(poc.solidityCode));
const pocRoot = MerkleTree(pocHashes).root();
// pocRoot anchored on-chain
```

**Output**:
- `PoC[]` (IPFS-pinned)
- `pocRoot` (bytes32, Merkle root)
- Each finding now has `pocHash` (if generated)

---

### 5. Gas Profiler

**Location**: `agent/src/tools/gas-profiler.ts` (Phase 3)

**Responsibility**: Measure real gas savings via deployed benchmarks on Mantle Sepolia.

**For each `GasSuggestion`**:

1. **Generate micro-benchmarks**:
   ```solidity
   // Bench_Original_1.sol
   contract BenchOriginal {
       // Original pattern
       function benchmark() public { /* original code */ }
   }
   
   // Bench_Optimized_1.sol
   contract BenchOptimized {
       // Optimized pattern
       function benchmark() public { /* optimized code */ }
   }
   ```

2. **Deploy both**:
   ```bash
   forge create --rpc-url https://rpc.sepolia.mantle.xyz \
     --private-key $AGENT_PRIVATE_KEY \
     Bench_Original_1.sol:BenchOriginal > original.json
   forge create --rpc-url https://rpc.sepolia.mantle.xyz \
     --private-key $AGENT_PRIVATE_KEY \
     Bench_Optimized_1.sol:BenchOptimized > optimized.json
   ```

3. **Measure gas**:
   ```bash
   forge test --fork-url https://rpc.sepolia.mantle.xyz \
     --gas-report > gas_report.txt
   ```
   Extract: `originalGas`, `optimizedGas` from report

4. **Compute deltas**:
   ```
   savedGas = originalGas - optimizedGas
   gasPriceWei = eth_gasPrice() on Mantle
   savedMNT = (savedGas * gasPriceWei) * 1000 / 1e18  // per 1000 calls
   savedBytes = calldata encoding diff
   daLayers = EigenDA layer impact (1-4)
   ```

5. **Anchor on-chain**:
   ```typescript
   const tx = await gasAttester.attest(
     contractHash,
     suggestion,
     originalGas,
     optimizedGas,
     savedBytes,
     savedMNT,
     daLayers
   );
   ```

**Output**:
- `GasRecord[]` (on-chain in `GasAttestation.sol`)
- Tx hashes for each record
- `gasAttestationId` (bytes32) to link from main audit

**Key Difference from Competitors**:
- Competitors estimate gas savings (heuristic)
- MantleShield measures gas savings (measured on actual chain)

---

### 6. IPFS Pinning

**Location**: `agent/src/tools/ipfs-pin.ts` (Phase 2)

**Responsibility**: Pin full audit report + PoC files to IPFS.

**Content to pin**:
1. **Full report JSON**:
   ```json
   {
     "auditId": "uuid",
     "targetHash": "0x...",
     "findings": [{...}],
     "gasRecords": [{...}],
     "pocRoot": "0x...",
     "agentId": 1,
     "timestamp": 1234567890,
     "signings": [
       {
         "findingId": "...",
         "signature": "0x..."
       }
     ]
   }
   ```

2. **PoC test files** (directory):
   ```
   pocs/
   ├── test_PoC_Reentrancy.t.sol
   ├── test_PoC_Overflow.t.sol
   └── ...
   ```

3. **Merkle proof helper** (JSON):
   ```json
   {
     "pocRoot": "0x...",
     "hashes": [
       { "id": "...", "hash": "0x..." },
       { "id": "...", "hash": "0x..." }
     ]
   }
   ```

**Pinning Service**:
- Pinata (via JWT) — preferred for reliability
- Alternative: web3.storage (via token)

**Configuration**:
- `IPFS_PINNING_SERVICE` (env var: "pinata" or "web3storage")
- `IPFS_PINNING_JWT` (env var: API token)

**Output**:
- `findingsURI` (IPFS CID/URL)
- `sha256` (hash of report JSON)

---

### 7. On-Chain Attestation Contracts

**Location**: `contracts/src/`

#### AuditAttestation.sol

**Purpose**: Registry for audit findings, PoC Merkle roots, gas attestations, challenge/resolution.

**State**:
```solidity
struct AuditRecord {
    bytes32 targetHash;       // keccak256(source or address)
    string findingsURI;       // IPFS CID
    bytes32 pocRoot;          // Merkle root of PoC hashes
    bytes32 gasAttestationId; // pointer to GasAttestation.sol
    uint8 riskScore;          // 0-100
    uint256 agentId;          // ERC-8004 identity
    uint256 stakedRep;        // reputation staked
    uint256 timestamp;
    bool challenged;
    bool resolved;
    address auditor;
}

mapping(uint256 => AuditRecord) public audits;
```

**Key Functions**:
```solidity
function attest(...) returns (uint256 auditId)
function challengeFinding(uint256 auditId, bytes32 evidenceHash)
function resolveChallenge(uint256 auditId, bool upheld)
function getRecord(uint256 auditId) returns (AuditRecord)
```

**Events**:
```solidity
event Attested(uint256 auditId, bytes32 targetHash, uint256 agentId, ...);
event Challenged(uint256 auditId, address challenger, bytes32 evidence, ...);
event Resolved(uint256 auditId, bool upheld, int256 repDelta, ...);
```

#### GasAttestation.sol

**Purpose**: Registry for measured gas optimization benchmarks.

**State**:
```solidity
struct GasRecord {
    bytes32 contractHash;
    string suggestion;
    uint256 originalGas;
    uint256 optimizedGas;
    uint256 savedBytes;
    uint256 savedMNT;
    uint256 daLayers;
    uint256 timestamp;
    address benchmarker;
}

mapping(uint256 => GasRecord) public records;
mapping(bytes32 => uint256[]) public auditGasRecords; // auditId => recordIds
```

**Key Functions**:
```solidity
function attest(...) returns (uint256 recordId)
function gasSaved(uint256 recordId) returns (uint256)
function linkToAudit(bytes32 auditId, uint256[] calldata recordIds)
function getAuditGasRecords(bytes32 auditId) returns (uint256[])
```

---

### 8. Frontend (Next.js)

**Location**: `web/app`

**Pages**:
- `/` — Audit form + hero (`web/app/page.tsx`)
- `/explorer` — Browse public attestations, bounded getLogs, risk score badges (`web/app/explorer/page.tsx`)
- `/agent` — ERC-8004 identity card with reputation history and feedback button (`web/app/agent/page.tsx`)
- `/audit/[id]` — Full audit detail with findings, gas benchmarks, attestation record (`web/app/audit/[id]/page.tsx`)

**Components**:
- `AuditDetail` — tabbed view: findings / gas benchmarks / attestation record
- `FindingCard` — severity badge, code snippet, PoC download (base64 decode), forge command, reasoning trace
- `GasDeltaTable` — before/after gas, MNT savings per 1000 calls, DA layers, explorer tx links
- `ChallengeButton` — on-chain `challengeFinding` via wagmi write
- `FeedbackButton` — ERC-8004 `giveFeedback` with score slider and tag selection
- `RiskScoreRing` — animated SVG ring with risk score gradient
- `SeverityBadge` — color-coded severity label
- `ConnectButton` — wagmi wallet connection

**Technology**:
- Next.js 15 (App Router)
- TypeScript
- Tailwind CSS
- viem (contract reads/writes)
- wagmi (wallet connection)

---

### 9. GitHub Action

**Location**: `action/action.yml`

**Trigger**: `on: [pull_request]`

**Input**:
- `contract-path`: directory to audit
- `severity-threshold`: fail PR if >= threshold
- `api-endpoint`: MantleShield API URL

**Behavior**:
1. Run audit via MantleShield API
2. Post PR comment with:
   - Findings table (severity badges)
   - Gas optimization suggestions + MNT savings
   - PoC test command to reproduce locally
3. Exit with code 1 if findings >= severity threshold

---

### 10. MCP Server

**Location**: `mcp/src/index.ts`

**Tools** (5 total):
1. `audit_contract` — run full audit
2. `gas_profile` — gas optimization analysis
3. `get_attestation` — fetch audit record from chain
4. `challenge_finding` — submit dispute
5. `get_agent_reputation` — ERC-8004 reputation lookup

**Transport**: JSON-RPC 2.0 (HTTP + stdio)

**Port**: 3002 (configurable via `MCP_SERVER_PORT` env var)

**Use Case**: Claude, Cursor, Windsurf can call MantleShield as a tool within their agentic loops.

---

## Mantle Integration Specifics

### Chain Configuration

```typescript
// viem chain definition
export const mantleSepolia = {
  id: 5003,
  name: 'Mantle Sepolia',
  nativeCurrency: {
    name: 'Mantle',
    symbol: 'MNT',
    decimals: 18,
  },
  rpcUrls: {
    default: { http: ['https://rpc.sepolia.mantle.xyz'] },
  },
  blockExplorers: {
    default: { name: 'Mantlescan', url: 'https://sepolia.mantlescan.xyz' },
  },
};
```

### ERC-8004 Integration

**Registration**:
```typescript
const agentRegistration = {
  type: 'registration-v1',
  name: 'MantleShield',
  description: 'Mantle-native audit + gas optimizer',
  services: [
    { name: 'MCP', endpoint: 'https://mcp.mantleshield.xyz/mcp', version: '1.0' },
    { name: 'A2A', endpoint: 'https://api.mantleshield.xyz/audit', version: '1.0' },
  ],
  registrations: [
    {
      agentId: 1,
      agentRegistry: 'eip155:5003:0x8004A169FB4a3325136EB29fA0ceB6D2e539a432',
    },
  ],
};

// Pin to IPFS, register with IdentityRegistry.register(...)
```

**Reputation Staking**:
```typescript
// Per audit, stake reputation
const stakedRep = 10; // 10 reputation points
await attestation.attest(..., stakedRep);

// If challenged and false positive confirmed:
// ReputationRegistry.giveFeedback(agentId, -stakedRep, "false-positive", ...);
```

---

## Environment Variables (Required & Optional)

**Required**:
- `OPENROUTER_API_KEY` — LLM synthesis
- `MANTLE_RPC_URL` — Blockchain interactions
- `AGENT_PRIVATE_KEY` — Wallet for on-chain operations

**Recommended**:
- `OPENROUTER_MODEL` — LLM model selection
- `IPFS_PINNING_JWT` — IPFS pinning service auth
- `IDENTITY_REGISTRY_ADDR` — ERC-8004 registry address
- `REPUTATION_REGISTRY_ADDR` — ERC-8004 reputation registry

**Optional** (moonshot features):
- `ALLORA_API_ENDPOINT` — Volatility feed integration
- `TENCENT_CLOUD_*` — GPU backend for private audits

See `.env.example` for full list and descriptions.

---

## Data Flow Example

### User: "Audit my contract"

1. **Frontend** (web/app/page.tsx)
   - User pastes Solidity source
   - Clicks "Audit Contract"
   - Sends POST to `/api/audit` with source code

2. **Agent Service** (agent/src/index.ts)
   - Receives source code
   - **Slither static analysis**: invoke Python subprocess
   - **Mantle gas rules**: apply 20 detection rules
   - **LLM synthesis**: OpenRouter call for triage + rationale
   - **PoC generation**: for CRITICAL/HIGH findings
   - **Gas profiling**: deploy benchmarks, measure savings
   - **IPFS pinning**: pin report + PoCs
   - **On-chain attestation**: call `AuditAttestation.attest(...)`
   - Return: auditId + IPFS link + tx hash

3. **Frontend** (reports back)
   - Poll for result
   - Fetch IPFS report
   - Render findings table, gas delta, PoC downloads
   - Show Mantle Explorer link
   - Display ERC-8004 agent card

4. **User verifies** (optional)
   - Download PoC test file
   - Run: `forge test --fork-url https://rpc.sepolia.mantle.xyz --match-contract PoC_Reentrancy`
   - Test passes: vulnerability confirmed
   - Challenge finding on-chain if false positive suspected

---

## Testing Strategy

### Unit Tests
- Solidity contracts: `forge test` (contracts/test/)
- TypeScript: Jest (agent/, mcp/, web/)

### Integration Tests
- Deploy contracts to Mantle Sepolia
- Run full audit pipeline on public test contract
- Verify IPFS pinning + on-chain records

### E2E Tests
- Frontend submit → audit result → Mantle Explorer verification

---

## Performance & Scaling

**Single Audit**:
- Slither: ~10-20s (depends on contract size)
- LLM synthesis: ~5-15s (OpenRouter API call)
- PoC generation: ~10-20s per PoC (compile + validate)
- Gas profiling: ~30-60s per suggestion (deploy + measure)
- IPFS pinning: ~2-5s
- On-chain attestation: ~10-20s (block time on Sepolia)

**Total per audit**: ~2-5 minutes (depending on findings count)

**Concurrency**: Handle 10+ concurrent audits (agent service can queue/batch)

---

## Security Considerations

1. **No hardcoded secrets** — all credentials from env vars
2. **EIP-712 signing** — findings signed by agent private key
3. **Reputation staking** — agent's identity at risk on each finding
4. **Challenge mechanism** — false positives can be disputed on-chain
5. **IPFS immutability** — reports cannot be modified after pinning
6. **Contract verification** — all deployed contracts verified on explorer

---

## Future Extensions (Moonshot)

1. **Multi-agent debate** — two agents audit independently, compare verdicts
2. **Allora integration** — volatility feed as severity multiplier
3. **x402 metering** — charge MNT per audit, distribute to agent account
4. **Tencent Cloud GPU** — optional self-hosted DeepSeek-Coder-V2 backend
5. **Custom rules engine** — allow protocol teams to define domain-specific checks

---

## References

- **Solidity**: https://docs.soliditylang.org/
- **Foundry**: https://book.getfoundry.sh/
- **Mantle**: https://docs.mantle.xyz/
- **ERC-8004**: https://eips.ethereum.org/EIPS/eip-8004
- **viem**: https://viem.sh/
- **OpenRouter**: https://openrouter.ai/docs
- **IPFS**: https://docs.ipfs.io/
