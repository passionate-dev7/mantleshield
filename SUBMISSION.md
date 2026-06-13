# MantleShield — DoraHacks Submission Checklist

**Hackathon**: Mantle Turing Test 2026, Phase 2 "AI Awakening"
**Track**: 5 — AI DevTools (gas optimization tools + audit assistants)
**Target Prizes**: Track 5 First ($8,500) + Grand Champion ($9,000) + Best UI/UX ($3,000)

---

## Qualification Gate (MUST COMPLETE)

- [ ] **AuditAttestation.sol** deployed to Mantle Sepolia 5003
  - Address: `_______________`
  - Verified on https://sepolia.mantlescan.xyz/address/`_______________`#code

- [ ] **GasAttestation.sol** deployed to Mantle Sepolia 5003
  - Address: `_______________`
  - Verified on https://sepolia.mantlescan.xyz/address/`_______________`#code

- [ ] **ERC-8004 Agent Registration**
  - Agent ID: `_______________`
  - Registration TX: `_______________`
  - Identity Registry: `0x8004A169FB4a3325136EB29fA0ceB6D2e539a432`

- [ ] **At least 1 real audit attestation TX on Mantle**
  - Audit TX: `_______________`
  - Attested event visible on explorer

- [ ] **Public frontend live**
  - URL: `_______________` (Vercel)
  - Accepts contract source code (paste), submits audit

- [ ] **Demo video >= 2 minutes**
  - URL: `_______________` (YouTube)
  - Shows: paste contract → findings render → PoC download → gas delta table → on-chain tx

- [ ] **Open-source repository**
  - URL: `_______________` (GitHub)
  - License: MIT
  - No secrets committed (no .env, no OPENROUTER_API_KEY, no PRIVATE_KEY)

- [ ] **One-line pitch in repo description**
  - Example: "Mantle-native smart contract auditor generating runnable Foundry PoC exploits per finding, measuring real on-chain gas savings, and bonding every verdict to ERC-8004 reputation stakes."

---

## 20-Project Deployment Award (FREE POINTS — AUTO-UNLOCK)

All items in Qualification Gate PLUS:

- [ ] `GasAttestation.sol` deployed (Tier 2 differentiator active)
- [ ] Deploy on Day 2-3 (early, before deadline)

---

## Technical Rubric Coverage (30%)

**Judge Signal**: "End-to-end live on Mantle, production-ready"

- [ ] **Deployed contracts verified on explorer**
  - Both contracts have green "Verified" badge on sepolia.mantlescan.xyz
  - Constructor arguments visible and correct

- [ ] **Real attestation TX on Mantle**
  - `AuditAttestation.Attested` event visible
  - Parameters: targetHash, agentId, riskScore, pocRoot, gasAttestationId all filled (not 0)
  - Timestamp recent (not hardcoded epoch 0)

- [ ] **PoC tests runnable locally**
  - At least 1 PoC test file included in repo
  - Can run: `forge test --fork-url https://rpc.sepolia.mantle.xyz --match-contract PoC_*`
  - Test passes (vulnerability reproduced)

- [ ] **Gas benchmarks measured on actual chain**
  - At least 1 GasAttestation.attest call from frontend/agent
  - Original gas != optimized gas (not dummy data)
  - TX visible on explorer with savedMNT > 0

- [ ] **No silent failures**
  - Agent logs errors, never hides them
  - If Slither fails, report states "analysis incomplete" — no `riskScore = 0` passed off as "clean"
  - If LLM call fails, user sees error message, not empty findings

- [ ] **IPFS reports are real**
  - `findingsURI` points to valid IPFS JSON
  - JSON contains: targetHash, findings array, pocRoot, agentId, timestamp
  - Not an empty object or hardcoded fixture

---

## Ecosystem Fit (20%)

**Judge Signal**: "Deep Mantle stack, DeFi integration"

- [ ] **20 Mantle-specific audit rules implemented**
  - 15 absorbed from `mantle-audit-assistant` (with attribution)
  - 5 new EigenDA rules (DA-01 through DA-05)
  - Rules are invoked in agent pipeline, not just listed in README

- [ ] **EigenDA cost model applied**
  - Gas optimization suggestions recognize "calldata is expensive on Mantle"
  - Recommendations differ from Ethereum (prefer storage, custom errors, event batching)
  - Documentation explains the inversion

- [ ] **MNT-denominated gas savings**
  - Gas deltas converted to MNT cost, not just Wei
  - Current gas price fetched from Mantle RPC (`eth_gasPrice`)
  - Savings calculated per 1000 calls (not per single call)

- [ ] **MantleShield positioned as ecosystem infrastructure**
  - README states: "Use MantleShield to audit your Track 1/3/6 contracts"
  - GitHub Action makes it easy for other hackathon teams to adopt
  - MCP server opens integrations with agent workflows

- [ ] **Attribution for absorbed code**
  - `mantle-audit-assistant` MIT rules credited in ARCHITECTURE.md
  - Specific rules (G-01..G-15) attributed in gas-review.ts comments
  - `erc-8004-contracts` MIT interfaces acknowledged

---

## Business Potential (20%)

**Judge Signal**: "Credible GTM, product-market fit"

- [ ] **GitHub Action for CI/CD**
  - `action/action.yml` contains working action definition
  - Example YAML in README shows copy-paste workflow
  - Action posts PR comment with findings + gas table

- [ ] **MCP server for agent workflows**
  - `mcp/src/index.ts` exposes 5 tools with full JSON schemas
  - Tools: audit_contract, gas_profile, get_attestation, challenge_finding, get_agent_reputation
  - MCP integration documented in README

- [ ] **Open attestation registry**
  - All audit records queryable on-chain (AuditAttestation.getRecord)
  - Reports pinned to public IPFS (permissionless access)
  - Positioning: "MantleShield is infrastructure, not a walled garden"

- [ ] **Revenue model indicated** (even if moonshot)
  - x402 metering described in ARCHITECTURE.md (Tier 3)
  - Per-audit MNT fee model outlined
  - Or alternative: freemium (free audits, paid premium GA)

- [ ] **Real GTM path**
  - GitHub Action as primary customer acquisition
  - Discord/Twitter outreach to Mantle dev community
  - Integration with existing CI/CD workflows
  - Not just "users visit website"

---

## Innovation (20%)

**Judge Signal**: "Original, no forks/clones"

- [ ] **Proof-of-Finding (PoC) Merkle tree**
  - All PoC test files hashed and Merkle root computed
  - `pocRoot` anchored on-chain in AuditAttestation
  - Any third party can: download PoC → hash → verify against root
  - No other audit tool in Track 5 does this

- [ ] **On-chain measured gas delta** (not estimated)
  - `GasAttestation.sol` records measure real gas on Mantle Sepolia
  - Benchmarks deployed, executed, measured, recorded
  - Tx hashes visible on explorer as proof
  - Competitors estimate; we measure

- [ ] **Reputation staking per audit**
  - `AuditAttestation.attest` accepts `stakedRep` parameter
  - Each audit wagers agent's ERC-8004 reputation
  - `challengeFinding` + `resolveChallenge` auto-slash on false positive
  - Reputation becomes economically meaningful (not decorative)

- [ ] **Multi-model flexibility via OpenRouter**
  - Configured via `OPENROUTER_API_KEY` + `OPENROUTER_MODEL` env vars
  - Not locked to single provider (Claude / OpenAI / Google / Meta / etc.)
  - Allows users to swap models: `OPENROUTER_MODEL=openai/gpt-4o`
  - Real architectural flexibility

- [ ] **EIP-712 signed findings**
  - Each finding signed by agent wallet before inclusion in IPFS report
  - Signature verifiable without trusting LLM provider
  - Cryptographic provenance chain

- [ ] **Differentiates from Conatus**
  - Conatus: no PoC generation, no reputation staking, no gas delta measurement
  - MantleShield: all three are core features
  - Head-to-head comparison in README or SUBMISSION.md

---

## UX (10%)

**Judge Signal**: "Low friction, intuitive"

- [ ] **Single-paste audit UX**
  - Home page: large textarea for contract source
  - "Audit Contract" button is prominent
  - No multi-step wizard, no sign-up required
  - Works on desktop AND mobile (responsive Tailwind)

- [ ] **Gas delta table clarity**
  - Findings grouped by severity (CRITICAL at top)
  - Gas optimizations shown in table: before gas | after gas | MNT saved | DA layers
  - Copy buttons for MantleScan links, PoC commands

- [ ] **One-click PoC download**
  - Per finding: "Download PoC Test" button
  - Button also shows: `forge test --fork-url https://... --match-contract PoC_*` command
  - Copy to clipboard button for command

- [ ] **Mobile responsive**
  - Frontend works on iPhone, tablet, desktop
  - No horizontal scroll required
  - Touch-friendly buttons (48px+ tap targets)
  - Readable font size (> 14px on mobile)

- [ ] **Quick feedback loop**
  - Submit audit → loading spinner → results render in < 5 seconds
  - (Slow phases like gas profiling can be async; show "measuring..." state)
  - Error messages are clear: "Contract syntax error at line 42"

- [ ] **Agent card visual appeal**
  - ERC-8004 identity NFT art (or auto-generated avatar)
  - Reputation score prominently displayed
  - Audit count badge
  - Link to Mantle Explorer for identity contract

---

## Judge-Specific Alignments

### Z.ai (AI Technical Rigor)

- [ ] **Reasoning traces exported per finding**
  - Each finding in IPFS JSON has `reasoning: "why we flagged this and how Mantle changes it"`
  - Traces are human-readable, not internal model state

- [ ] **PoC tests as executable proof**
  - Finding claim: "reentrancy at line 47"
  - Proof: runnable `test_PoC_Reentrancy.t.sol` that triggers it
  - Not LLM opinion; executable truth

- [ ] **OpenRouter integration (not single-LLM lock)**
  - Configured to use multi-model, not hardcoded Claude/GPT
  - Users can swap models via env var
  - Demonstrates model-agnostic architecture

- [ ] **No hallucinated findings**
  - Every finding is anchored to Slither + gas rule + (optional) manual LLM review
  - If Slither and gas rules both miss it, LLM shouldn't fabricate
  - System prompt explicitly warns against false positives

### UHK (Academic Reproducibility)

- [ ] **PoC Merkle root is reproducibility primitive**
  - `pocRoot` on-chain: `0x...`
  - Developer downloads PoC files from IPFS
  - Hashes files: `keccak256(test_PoC_Reentrancy.t.sol)` → matches tree
  - Runs test: `forge test` → passes
  - Deterministic, chain-independent, reproducible by anyone

- [ ] **Full documentation of methodology**
  - ARCHITECTURE.md explains each pipeline stage
  - Gas profiler section: deploy → measure → compute delta → anchor
  - Template systems for PoC generation documented

- [ ] **Published rules list**
  - README lists 20 audit rules (G-01..G-15, DA-01..DA-05)
  - Each rule has description + Mantle context
  - Open-source: anyone can review and critique

### Hashed (Measurable Performance)

- [ ] **Real gas delta, not estimated**
  - `GasAttestation.sol` contains actual `originalGas`, `optimizedGas` from Mantle Sepolia
  - Tx hashes prove benchmarks ran on-chain
  - Not a heuristic formula; measured truth

- [ ] **Reputation stakes are real**
  - `stakedRep` field in `AuditAttestation` is non-zero (actual reputation points staked)
  - If false positive: `giveFeedback(agentId, -stakedRep)` auto-slash
  - Economic accountability, not decorative

- [ ] **On-chain metrics dashboard** (optional)
  - Simple contract view showing: total audits, avg risk score, reputation balance
  - Not required for qualification, but impressive if included

### Tencent Cloud (Compute Angle)

- [ ] **Optional GPU backend documented** (Tier 3 moonshot)
  - ARCHITECTURE.md mentions DeepSeek-Coder-V2 option
  - `TENCENT_CLOUD_*` env vars outlined in .env.example
  - Not required for Phase 1, but shows compute-native thinking

---

## DoraHacks Submission Form Fields

**Project Name**:
MantleShield

**Track**:
Track 5 — AI DevTools

**Category** (if applicable):
Smart Contract Security & Optimization

**One-line Pitch** (copy from repo description):
Mantle-native smart contract auditor generating runnable Foundry PoC exploits per finding, measuring real on-chain gas savings, and bonding every verdict to ERC-8004 reputation stakes.

**Deployed Contracts**:
- AuditAttestation.sol: `0x...` (Mantle Sepolia 5003)
- GasAttestation.sol: `0x...` (Mantle Sepolia 5003)
- ERC-8004 Agent ID: `...`

**Explorer Verification Links**:
- https://sepolia.mantlescan.xyz/address/`...`#code
- https://sepolia.mantlescan.xyz/address/`...`#code

**Frontend URL**:
https://mantleshield.vercel.app

**Demo Video**:
https://www.youtube.com/watch?v=`...` (>= 2 min, shows paste → audit → PoC → gas delta → tx)

**GitHub Repository**:
https://github.com/`...` (MIT license, no secrets)

**Abstract** (200-300 words):
MantleShield solves three critical gaps in smart contract auditing for Mantle:

1. **Unverifiable LLM claims** → Every finding is proven by a runnable Foundry test. The test hash is anchored in a Merkle tree on-chain. Developers can reproduce locally and verify proof.

2. **Estimated gas savings** → We measure gas delta on actual Mantle Sepolia transactions. No heuristics. Every benchmark is deployed, executed, and recorded on-chain with tx hash.

3. **Decorative on-chain reputation** → The agent stakes reputation on each audit. If a finding is false positive, on-chain challenge mechanism auto-slashes the agent's ERC-8004 reputation. Reputation becomes economically meaningful.

MantleShield also recognizes Mantle's inverted gas model: L1 data posting dominates at ~90% of cost. Our 20 audit rules (15 from mantle-audit-assistant + 5 new EigenDA rules) optimize for calldata compression and storage preference — the inverse of Ethereum heuristics.

**Track Coverage**:
- ✅ AI DevTools angle: LLM synthesis + OpenRouter multi-model
- ✅ Gas optimization: 20 Mantle-specific rules + measured delta
- ✅ Audit assistant: static analysis + PoC generation
- ✅ Tencent Cloud angle: optional DeepSeek-Coder-V2 GPU backend

**Judge Alignment**:
- Technical (30%): Live contracts + real attestations + PoC tests
- Innovation (20%): PoC Merkle root + measured gas + reputation staking (unique to MantleShield)
- Ecosystem Fit (20%): Mantle-native, GA for other teams, MCP for agents
- Business (20%): GitHub Action GTM + CI/CD integration
- UX (10%): Single-paste audit, gas table, mobile responsive

---

## Final Pre-Submission Checklist

- [ ] **All secrets removed from repo**
  - No OPENROUTER_API_KEY committed
  - No AGENT_PRIVATE_KEY committed
  - No IPFS_PINNING_JWT committed
  - `.env.example` present, actual `.env.local` in .gitignore

- [ ] **Contracts compile and tests pass**
  ```bash
  cd contracts && forge test
  # All tests pass
  ```

- [ ] **Frontend builds and runs locally**
  ```bash
  cd web && npm install && npm run build && npm run dev
  # http://localhost:3000 loads, form works
  ```

- [ ] **Agent service initializes**
  ```bash
  cd agent && npm install && npm run dev
  # Prints "MantleShield Agent initialized"
  ```

- [ ] **README is clear and complete**
  - One-line pitch at top
  - Quick start section
  - Feature breakdown
  - Deployed contract addresses (TBD markers OK)
  - Architecture diagram
  - No absolute machine paths (all relative)

- [ ] **ARCHITECTURE.md is comprehensive**
  - Component-by-component breakdown
  - Data flow example (user audits contract)
  - Mantle integration specifics
  - Environment variables documented

- [ ] **Demo video script is solid**
  - Opening: problem statement (30s)
  - Audit run: paste → findings render (60s)
  - PoC: download + run → test passes (60s)
  - Gas: delta table + on-chain link (60s)
  - Identity: ERC-8004 card (30s)
  - Closing: GitHub Action + MCP (30s)
  - Total: 240s (4 min)

- [ ] **Submission form filled correctly**
  - Track: "Track 5 — AI DevTools"
  - Links all valid and accessible
  - Pitch matches GitHub description
  - Abstract is compelling and accurate

---

## If Time Permits (Tier 3 Moonshot)

- [ ] **Multi-agent debate** (Validation Registry)
  - Second agent audits same contract
  - Compare verdicts: agreement = high-confidence, disagreement = human review
  
- [ ] **Allora integration**
  - Pull volatility topic from Allora
  - Multiply finding severity by vol factor
  - Include Allora signature in report

- [ ] **x402 metering**
  - Charge MNT per audit
  - Distribute to agent's ERC-8004 account
  - Real revenue model demonstrated

- [ ] **Mainnet 5000 deploy** (optional)
  - Deploy contracts to Mantle mainnet
  - Real MNT gas costs (not testnet)
  - Adds legitimacy but not required

---

## Red Flags to Avoid (Will Auto-Fail)

- ❌ Secrets committed to repo (OPENROUTER_API_KEY visible)
- ❌ Contracts not deployed (submission says "address TBD")
- ❌ No on-chain events visible (no real attestation TX)
- ❌ PoC tests don't actually run or pass
- ❌ Gas profiler just estimates; no on-chain measurement
- ❌ Reputation staking claimed but not implemented
- ❌ Frontend is static mockup (doesn't submit to agent)
- ❌ Slither not integrated (just claims to do static analysis)
- ❌ Demo video is <2 minutes or doesn't show core flow
- ❌ README full of absolute machine paths (./...)
- ❌ Hardcoded dummy data (fake tx hashes, fake risk scores, fake gas deltas)

---

## Success Criteria

**Minimum** (clear gate, qualify):
- Both contracts deployed & verified
- 1 real attestation TX on Mantle
- Frontend works (paste → submit)
- Demo video shows flow
- Code is open-source, no secrets

**Strong** (win Track 5 First):
- All Tier 2 differentiators implemented
- 20 gas rules active, not just listed
- PoC tests runnable and pass
- Gas benchmarks measured on actual chain
- GitHub Action functional
- MCP server deployed

**Excellent** (Grand Champion contender):
- Tier 2 + at least 1 Tier 3 moonshot
- Multi-agent debate OR Allora integration
- Comprehensive documentation & architectural depth
- Judge-specific signals hit (Z.ai rigor, UHK reproducibility, Hashed metrics, etc.)
- Business GTM credible (not just tech demo)

---

## Timeline

| Day | Milestone | Status |
|-----|-----------|--------|
| 1 | Monorepo scaffold, contracts (Phase 0-1) | ✓ (today) |
| 2 | Deploy contracts, register ERC-8004 | TBD |
| 3 | Audit pipeline (Slither + gas rules + LLM) | TBD |
| 4 | PoC generator + gas profiler | TBD |
| 5 | Frontend + IPFS pinning | TBD |
| 6 | GitHub Action + MCP server | TBD |
| 7 | Polish, demo video, submission | TBD |

---

**Last Updated**: 2025-06-13 (today — scaffold day)

**Questions?** Refer to PRD: `../prd/track-5-ai-devtools.md` and ARCHITECTURE.md.
