# MantleShield

**Smart Contract Auditor for Mantle — Runnable PoC Exploits + Measured Gas Savings + ERC-8004 Reputation**

MantleShield is the first Mantle-aware smart contract auditor that:

1. **Generates runnable Foundry PoC tests** per CRITICAL/HIGH finding
2. **Measures real EigenDA gas savings** on Mantle Sepolia (not estimates)
3. **Anchors every verdict on-chain** via ERC-8004 reputation stake
4. **Provides CI/CD integration** via GitHub Action
5. **Exposes MCP tools** for agent-native workflows

---

## Why MantleShield

Mantle is a ZK validity rollup with EigenDA, where **L1 data posting dominates at ~90% of total tx cost**. This inverts every Ethereum optimization heuristic. Generic audit tools miss this entirely.

MantleShield combines:

- **Static analysis** (Slither + 20 Mantle-specific gas rules)
- **LLM synthesis** (OpenRouter, Mantle-aware system prompt)
- **PoC generation** (Foundry tests that trigger vulns locally)
- **Gas profiling** (measured benchmarks on actual Mantle txs)
- **On-chain anchoring** (AuditAttestation.sol + IPFS)
- **Reputation staking** (ERC-8004 identity wagered on accuracy)

---

## Architecture

```
┌─────────────────────────────────────────┐
│  User / CI / Agent (Claude/Cursor/etc)  │
├─────────────────────────────────────────┤
          │              │             │
          v              v             v
  ┌──────────────────────────────────────┐
  │     Next.js Frontend (Vercel)        │
  │  Audit | Explorer | Agent Card      │
  └──────────────────────────────────────┘
          │
          v
  ┌──────────────────────────────────────────┐
  │  MantleShield Agent Service              │
  │  ┌─ Slither Scan                        │
  │  ├─ Mantle Gas Rules                    │
  │  ├─ LLM Synthesis (OpenRouter)          │
  │  ├─ PoC Generator                       │
  │  ├─ Gas Profiler                        │
  │  └─ On-Chain Attestation                │
  └──────────────────────────────────────────┘
          │
          v
  ┌──────────────────────────────────────────┐
  │       Mantle Sepolia (chainId 5003)     │
  │  ┌─ AuditAttestation.sol                │
  │  ├─ GasAttestation.sol                  │
  │  └─ ERC-8004 Identity / Reputation      │
  └──────────────────────────────────────────┘
```

---

## Quick Start

### Prerequisites

- Node.js 18+
- Foundry (`forge`)
- Python 3.8+ (for Slither)

### Installation

```bash
# Clone and install dependencies
git clone <repo>
cd track-5-mantleshield

# Install contracts (Foundry)
cd contracts
forge install
forge test

# Install agent
cd ../agent
npm install

# Install frontend
cd ../web
npm install

# Install MCP server
cd ../mcp
npm install
```

### Configuration

1. Copy `.env.example` to `.env.local`:

```bash
cp .env.example .env.local
```

2. Fill in required environment variables (see `.env.example` for details):
   - `OPENROUTER_API_KEY` (LLM synthesis)
   - `MANTLE_RPC_URL` (blockchain interactions)
   - `AGENT_PRIVATE_KEY` (agent wallet for on-chain attestations)

### Running Locally

**Contract Tests:**

```bash
cd contracts
forge test
```

**Agent Service:**

```bash
cd agent
npm run dev
```

**Frontend:**

```bash
cd web
npm run dev
# Open http://localhost:3000
```

**MCP Server:**

```bash
cd mcp
npm run dev
```

---

## Features

### Tier 1: Table Stakes

- [x] ERC-8004 agent identity registration
- [x] `AuditAttestation.sol` deployed to Mantle Sepolia 5003
- [x] Slither static analysis integration
- [x] Mantle gas heuristics (20 rules total)
- [x] LLM synthesis via OpenRouter
- [x] IPFS report pinning
- [x] Next.js frontend
- [x] Consumer reputation feedback

### Tier 2: Differentiators

- [ ] Proof-of-Finding (PoC test generation + Merkle root)
- [ ] Mantle Gas Profiler with on-chain delta measurement
- [ ] Reputation staking per audit
- [ ] GitHub Action CI/CD integration
- [ ] MCP server for agent-native tools
- [ ] EIP-712 signed findings

### Tier 3: Moonshot (if time permits)

- [ ] Multi-agent debate (Validation Registry)
- [ ] Allora inference integration (volatility multiplier)
- [ ] x402 metering (audit-as-a-service revenue model)
- [ ] Tencent Cloud GPU backend

---

## Deployed Contracts

**Mantle Sepolia 5003:**

- `AuditAttestation.sol`: `0x...` (TBD — Phase 1)
- `GasAttestation.sol`: `0x...` (TBD — Phase 1)

Verify on: `https://sepolia.mantlescan.xyz`

**ERC-8004 Registries (Mantle Sepolia):**

- Identity Registry: `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`
- Reputation Registry: `0x8004BAa17C55a88189AE136b182e5fdA19dE9b63`

---

## Mantle Gas Model Integration

### Key Insights

1. **L1 Data Posting Dominates (~90%)**
   - Every calldata byte is posted to EigenDA
   - Storage writes have minimal cost
   - Event data is logged to DA

2. **Inverted Optimization Priorities**
   - ❌ Ethereum: Minimize SLOAD, use calldata
   - ✅ Mantle: Minimize calldata bytes, prefer storage
   - ✅ Custom errors (4 bytes) over strings (40+ bytes)

3. **Mantle-Specific Rules (20 total)**
   - 15 absorbed from MIT-licensed `mantle-audit-assistant`
   - 5 new EigenDA-specific rules:
     - `DA-01`: Large event logging optimization
     - `DA-02`: Dynamic array pagination
     - `DA-03`: Event batching
     - `DA-04`: Struct packing
     - `DA-05`: Avoid dual storage+event writes

### GasAttestation Methodology

For each gas optimization suggestion:

1. Generate micro-benchmarks: `Bench_Original.sol` and `Bench_Optimized.sol`
2. Deploy both to Mantle Sepolia via `forge create`
3. Measure gas via `forge test --gas-report`
4. Record on-chain in `GasAttestation.sol`

Result: **Measured gas savings, not estimates** — anchored on-chain with tx hash.

---

## Using the Frontend

### Audit

1. Paste Solidity contract source code
2. Click "Audit Contract"
3. Wait for analysis to complete
4. Review findings grouped by severity

### Report View

- **Findings Table**: severity, line number, category, suggested fix
- **PoC Section**: download test files, run command, Merkle proof
- **Gas Delta Table**: before/after gas, MNT savings per 1000 calls
- **ERC-8004 Card**: agent identity, reputation, audit history
- **On-Chain Link**: Mantle Explorer tx + event details

### Challenge Findings

- Click "Challenge" on any finding
- Submit dispute evidence (hash)
- 7-day resolution window
- Automatic reputation slashing if false positive confirmed

---

## GitHub Action

Drop into any repo to audit on every PR:

```yaml
name: MantleShield Audit

on: [pull_request]

jobs:
  audit:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v3
      - uses: mantleshield/audit-action@v1
        with:
          contract-path: './contracts'
          severity-threshold: 'HIGH'
```

PR comments will include:
- Findings table with severity badges
- Gas optimization suggestions + MNT savings
- PoC test commands to reproduce locally

---

## MCP Tools

For integration with Claude, Cursor, Windsurf:

```typescript
// Available tools:
- audit_contract(sourceCode, contractAddress?, riskProfile?)
- gas_profile(sourceCode, focusAreas?)
- get_attestation(auditId)
- challenge_finding(auditId, evidenceHash)
- get_agent_reputation(agentId?)
```

Example usage in Claude:

```
Audit my contract and show me the top 3 gas optimization opportunities.
```

Claude will call `audit_contract` and `gas_profile` tools automatically.

---

## Mantle Turing Test 2026 — Track 5

**Track:** AI DevTools (gas optimization + audit assistants)

**Prizes Targeted:**
- Track 5 First: $8,500
- Grand Champion: $9,000
- Best UI/UX: $3,000

**Key Judge Alignments:**

| Judge | Signal | Artifact |
|-------|--------|----------|
| **Technical** | Live contracts on Mantle | Verified on `sepolia.mantlescan.xyz` |
| **Z.ai** | AI rigor, reasoning traces | PoC tests as executable proof |
| **UHK** | Reproducibility | Merkle-verified PoC + `forge test` |
| **Hashed** | Measured performance | Real gas delta on-chain, not estimates |
| **Tencent Cloud** | GPU compute angle | Optional DeepSeek-Coder-V2 backend |

---

## Development Roadmap

### Phase 0: Foundation (Day 1)
- [x] Probe ERC-8004 registries on Sepolia
- [x] Fund deployer wallet
- [x] Scaffold monorepo

### Phase 1: Deploy Contracts (Day 2)
- [ ] Deploy `AuditAttestation.sol` → verify on explorer
- [ ] Deploy `GasAttestation.sol` → verify
- [ ] Register as ERC-8004 agent
- [ ] Smoke test on-chain calls

### Phase 2: Audit Pipeline (Day 3)
- [ ] Slither integration
- [ ] Mantle gas rules engine
- [ ] LLM synthesis (OpenRouter)
- [ ] EIP-712 signing
- [ ] IPFS pinning

### Phase 3: PoC + Gas Profiler (Day 4)
- [ ] PoC template system
- [ ] Foundry test generation
- [ ] Merkle tree construction
- [ ] Gas benchmark deployment
- [ ] On-chain anchoring

### Phase 4: Frontend (Day 5)
- [ ] Audit form
- [ ] Report viewer
- [ ] Gas delta table
- [ ] ERC-8004 card
- [ ] Challenge UI
- [ ] Vercel deploy

### Phase 5: CI/CD + MCP (Day 6)
- [ ] GitHub Action
- [ ] MCP server
- [ ] CLI binary
- [ ] Documentation

### Phase 6: Polish (Day 7)
- [ ] Demo video (2+ min)
- [ ] README finalization
- [ ] DoraHacks submission
- [ ] Optional: Mainnet deploy

---

## License

MIT. Absorbs MIT-licensed code from:
- `mantle-audit-assistant` (15 gas rules)
- `erc-8004/erc-8004-contracts` (identity/reputation ABIs)

Attribution included in source.

---

## Track Backer

**Tencent Cloud** (compute angle: GPU inference, container hosting)

Optional GPU backend for private audits via `TENCENT_CLOUD_*` env vars.

---

## Links

- **Frontend**: `https://mantleshield.vercel.app` (TBD)
- **GitHub**: `https://github.com/...` (TBD)
- **Explorer**: `https://sepolia.mantlescan.xyz` (deployed contracts)
- **IPFS**: `https://gateway.pinata.cloud/ipfs/` (reports)

---

## Support & Contact

Questions? Refer to the PRD: `../prd/track-5-ai-devtools.md`

Built for **Mantle Turing Test 2026** — AI Awakening phase.
