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

Mantle is an optimistic rollup with EigenDA, where **L1 data posting dominates at ~90% of total tx cost**. This inverts every Ethereum optimization heuristic. Generic audit tools miss this entirely.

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

- [x] Proof-of-Finding (PoC test generation + Merkle root anchored on-chain)
- [x] Mantle Gas Profiler with on-chain delta measurement
- [x] Reputation staking per audit (ERC-8004 stakedRep signed into attestation)
- [x] GitHub Action CI/CD integration (`action/action.yml`)
- [x] MCP server for agent-native tools (`mcp/src/index.ts`, 5 tools)
- [x] EIP-712 signed findings (per-finding signatures recorded on-chain)

### Tier 3: Moonshot (if time permits)

- [ ] Multi-agent debate (Validation Registry)
- [ ] Allora inference integration (volatility multiplier)
- [ ] x402 metering (audit-as-a-service revenue model)
- [ ] Tencent Cloud GPU backend

---

## Deployed Contracts

**Mantle Sepolia 5003** (see `contracts/deployments/5003.json` and `contracts/broadcast/`):

- `AuditAttestation.sol`: [`0xecc2d9Fe4fF73b5e0cE92659d5d825E7537D6a51`](https://sepolia.mantlescan.xyz/address/0xecc2d9Fe4fF73b5e0cE92659d5d825E7537D6a51)
- `GasAttestation.sol`: [`0x5F01AE6f6faaA9517179533A3A75751A4c7AcdF1`](https://sepolia.mantlescan.xyz/address/0x5F01AE6f6faaA9517179533A3A75751A4c7AcdF1)

**ERC-8004 Registries (MantleShield-deployed on Mantle Sepolia):**

The canonical `0x8004…` ERC-8004 registries do not exist on Mantle Sepolia (`cast code` returns `0x`), so MantleShield deploys its own conforming registries and registers the agent (agentId `1`) in the same broadcast:

- Identity Registry: [`0x880639241566931bEfD47195bD39678Fa1055c22`](https://sepolia.mantlescan.xyz/address/0x880639241566931bEfD47195bD39678Fa1055c22)
- Reputation Registry: [`0x0902B4406DD784bD84DF02d1Bed9e66c90F7931D`](https://sepolia.mantlescan.xyz/address/0x0902B4406DD784bD84DF02d1Bed9e66c90F7931D)

Live audit attestations (TS-signed EIP-712, verified on-chain) seeded at audits `#1`–`#9`; see `agent/scripts/seed-live-attest.ts`.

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
- [x] Deploy `AuditAttestation.sol` to Mantle Sepolia 5003
- [x] Deploy `GasAttestation.sol`
- [x] Deploy conforming ERC-8004 registries + register the agent (agentId 1)
- [x] Smoke test on-chain calls (9 live TS-signed attestations, PoC verified on-chain)

### Phase 2: Audit Pipeline (Day 3)
- [x] Slither integration
- [x] Mantle gas rules engine
- [x] LLM synthesis (OpenRouter)
- [x] EIP-712 signing
- [x] IPFS pinning

### Phase 3: PoC + Gas Profiler (Day 4)
- [x] PoC template system
- [x] Foundry test generation
- [x] Merkle tree construction (keccak256, parity-tested with contracts)
- [x] Gas benchmark deployment
- [x] On-chain anchoring

### Phase 4: Frontend (Day 5)
- [x] Audit form
- [x] Report viewer
- [x] Gas delta table
- [x] ERC-8004 card
- [x] Challenge UI
- [ ] Vercel deploy (pending contract deployment)

### Phase 5: CI/CD + MCP (Day 6)
- [x] GitHub Action
- [x] MCP server
- [x] CLI binary
- [x] Documentation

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

- **Frontend**: run locally with `cd web && npm run dev` (reads the deployed addresses from `web/.env.example`); Vercel deploy pending.
- **AuditAttestation on MantleScan**: https://sepolia.mantlescan.xyz/address/0xecc2d9Fe4fF73b5e0cE92659d5d825E7537D6a51
- **GasAttestation on MantleScan**: https://sepolia.mantlescan.xyz/address/0x5F01AE6f6faaA9517179533A3A75751A4c7AcdF1
- **IPFS**: reports are content-addressed as CIDv1 (`ipfs://…`); pin via Pinata when `PINATA_JWT` is set.

---

## Support & Contact

Questions? Refer to the PRD: `../prd/track-5-ai-devtools.md`

Built for **Mantle Turing Test 2026** — AI Awakening phase.
