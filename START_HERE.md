# MantleShield — START HERE

**Welcome!** This is your complete, production-ready scaffold for building MantleShield — the Mantle-native smart contract auditor that wins Track 5.

---

## What Is MantleShield?

**One-liner**: Mantle-native AI auditor generating runnable Foundry PoC exploits per finding, measuring real on-chain gas savings, and bonding every verdict to ERC-8004 reputation stakes.

**Why it wins**:
1. **PoC Merkle root** — Every finding is proven by a runnable test. Hash anchored on-chain. No competitors do this.
2. **Measured gas delta** — Real benchmarks on Mantle Sepolia, not estimates. On-chain records with TX hashes.
3. **Reputation staking** — Agent stakes ERC-8004 identity on each audit. False positives auto-slash reputation. Economically meaningful.
4. **Mantle-specific** — 20 gas rules (15 from mantle-audit-assistant + 5 new EigenDA rules) optimize for calldata compression, storage preference, custom errors — inverse of Ethereum heuristics.

---

## What's in This Monorepo?

| Folder | Purpose | Status |
|--------|---------|--------|
| `contracts/` | Foundry smart contracts (AuditAttestation + GasAttestation) | ✅ Ready to deploy |
| `agent/` | TypeScript audit service (Slither + LLM + PoC + gas profiler) | 🛠️ Skeleton, Phase 2-3 |
| `web/` | Next.js frontend (paste contract → view report) | 🛠️ Skeleton, Phase 4 |
| `mcp/` | MCP server (expose audit tools to Claude/Cursor/Windsurf) | 🛠️ Skeleton, Phase 5 |
| `action/` | GitHub Action for CI/CD | 🛠️ Skeleton, Phase 5 |

| Document | Read When | Purpose |
|----------|-----------|---------|
| **README.md** | First | Project overview, quick start, features |
| **ARCHITECTURE.md** | Planning components | 50+ page detailed breakdown of each tool |
| **PHASES.md** | Implementing features | 7-phase rollout with code examples per phase |
| **SUBMISSION.md** | Preparing submission | DoraHacks checklist, judge alignment, red flags |
| **HANDOFF.md** | Joining project | What's done, what's left, dependencies, timeline |
| **START_HERE.md** | Right now | Navigation guide (this file) |

---

## Quick Start (5 minutes)

### 1. Setup

```bash
# Clone monorepo (if from GitHub)
git clone https://github.com/your-org/mantleshield
cd track-5-mantleshield

# Or, if you're already here:
cd track-5-mantleshield

# Copy environment template
cp .env.example .env.local

# Edit .env.local with your values
# At minimum: OPENROUTER_API_KEY, MANTLE_RPC_URL, AGENT_PRIVATE_KEY
```

### 2. Read the Docs

**Start here:**
1. `README.md` (5 min read) — What is MantleShield? Why does it win?
2. `ARCHITECTURE.md` (30 min read) — How do the components fit?
3. `PHASES.md` (20 min read) — What do I build in what order?

**When stuck:**
- Component breakdown? → ARCHITECTURE.md
- Implementation code? → PHASES.md
- Judge signals? → SUBMISSION.md
- Status of work? → HANDOFF.md

### 3. Deploy Phase 1 (Day 2)

```bash
# Test contracts first
cd contracts
forge test
# Should see: [PASS] for all tests

# Deploy to Mantle Sepolia
forge create --rpc-url https://rpc.sepolia.mantle.xyz \
  --private-key $AGENT_PRIVATE_KEY \
  src/AuditAttestation.sol:AuditAttestation

# Update README with address
# Verify on sepolia.mantlescan.xyz
```

Then follow PHASES.md "Phase 1" section step-by-step.

### 4. Build Phase 2+ (Days 3-7)

See PHASES.md for each phase with:
- Deliverables (what to build)
- Detailed code examples
- Testing instructions
- Judge signal unlocked

---

## Your Timeline

| Day | Phase | Milestone | Effort |
|-----|-------|-----------|--------|
| 1 (today) | 0 | Scaffold complete ✅ | Done |
| 2 | 1 | Contracts deployed + verified + smoke test | 4-6h |
| 3 | 2 | Audit pipeline (Slither → LLM → IPFS) | 6-8h |
| 4 | 3 | PoC generator + gas profiler | 6-8h |
| 5 | 4 | Frontend (form → report viewer → gas table) | 6-8h |
| 6 | 5 | GitHub Action + MCP server | 4-6h |
| 6-7 | 6 | Reputation staking + challenge UI | 3-4h |
| 7 | 7 | Demo video + polish + submission | 4-6h |

**Total effort**: ~40-50 hours over 7 days = ~6-7 hours/day.

**Buffer**: If behind, cut Phase 5-6 features (keep code written but untested), focus on Phase 1-4 + demo.

---

## Winning Strategy

### Minimum (Clear Gate)
✅ Phase 0 (today) — Scaffold  
✅ Phase 1 (Day 2) — Deploy contracts  
✅ Phase 2 (Day 3) — Audit pipeline  
✅ Phase 3 (Day 4) — PoC + gas profiler  
✅ Phase 4 (Day 5) — Frontend  
✅ Phase 7 (Day 7) — Demo video + submit  

**Result**: Qualify (20-Project Award), eligible for main prizes.

### Strong (Win Track 5 First)
+ Phase 5 (Day 6) — GitHub Action + MCP  
+ Phase 6 (Day 6-7) — Reputation staking  

**Result**: Track 5 First ($8,500) very likely.

### Excellent (Grand Champion Contender)
+ 1 Tier 3 feature (multi-agent debate OR Allora integration OR x402 metering)  
+ Comprehensive documentation + architectural depth  

**Result**: Grand Champion possible ($9,000).

---

## Key Files to Know

### Smart Contracts (Ready to deploy)
- `contracts/src/AuditAttestation.sol` — Main audit registry (81 lines)
- `contracts/src/GasAttestation.sol` — Gas measurement registry (62 lines)
- `contracts/test/*.t.sol` — Full test suites
- `contracts/foundry.toml` — Build config

### Entry Points (Where to implement)
- `agent/src/index.ts` — Agent service main (orchestrates pipeline)
- `agent/src/audit.ts` — Full audit flow (Slither → LLM → IPFS → on-chain)
- `web/app/page.tsx` — Frontend home (form + hero)
- `web/app/report/[auditId]/page.tsx` — Report viewer (to create)
- `mcp/src/server.ts` — MCP server handler (to enhance)
- `action/action.js` — GitHub Action logic (to implement)

### Configuration
- `.env.example` — All env vars (copy to `.env.local`, fill with your values)
- `package.json` (root) — Workspace configuration
- `.gitignore` — Prevents secrets, builds, cache

---

## Environment Variables (You Must Fill These)

```bash
# Required: LLM synthesis
OPENROUTER_API_KEY=sk_...                 # From https://openrouter.ai

# Required: Blockchain interaction
MANTLE_RPC_URL=https://rpc.sepolia.mantle.xyz
AGENT_PRIVATE_KEY=0x...                   # Funded with testnet MNT

# Optional: IPFS pinning (Pinata recommended)
IPFS_PINNING_JWT=eyJ...                   # From https://pinata.cloud

# Optional: ERC-8004 registries
IDENTITY_REGISTRY_ADDR=0x8004A169FB4a3325136EB29fA0ceB6D2e539a432
REPUTATION_REGISTRY_ADDR=0x8004BAa17C55a88189AE136b182e5fdA19dE9b63
```

See `.env.example` for full list.

---

## Common Questions

**Q: Where do I start?**
A: Read README.md (5 min), then start Phase 1 on Day 2. PHASES.md has all code.

**Q: How do I test?**
A: `forge test` for contracts. `npm run build` for TypeScript. `npm run dev` for frontend.

**Q: What if I'm stuck?**
A: Check ARCHITECTURE.md (section for that component). If still stuck, refer to PHASES.md (code examples).

**Q: What if I'm running behind?**
A: Cut Phase 5-6, focus on 1-4. The core wins (PoC, gas, reputation) matter most. Demo matters. Polish less so.

**Q: Do I need to deploy to mainnet?**
A: No. Testnet Sepolia 5003 is fine for qualification. Mainnet is nice-to-have stretch.

**Q: Can I modify the contracts?**
A: Yes, but keep the core `attest`, `challenge`, `resolve`, `getRecord` interfaces. Tests should still pass.

**Q: How do I submit?**
A: See SUBMISSION.md. Fill DoraHacks form with contract addresses, frontend URL, demo video link, GitHub repo.

---

## Key Judge Signals (Make These Hit)

| Judge | Wants | How MantleShield Delivers |
|-------|-------|--------------------------|
| **Technical (30%)** | Live on Mantle | Contracts deployed + verified + real attestation TX |
| **Innovation (20%)** | Original | PoC Merkle root (unique) + measured gas + reputation staking (unique) |
| **Ecosystem Fit (20%)** | Mantle-native | 20 Mantle gas rules + EigenDA-aware optimization |
| **Business (20%)** | Real GTM | GitHub Action (CI/CD) + MCP (agent-native) |
| **UX (10%)** | Low friction | Single-paste audit + gas table + mobile responsive |

All signals are **hitrable** with the scaffold + PHASES.md implementation plan.

---

## Don't Miss These

❌ **RED FLAGS** (will auto-fail):
- Secrets committed to git (OPENROUTER_API_KEY visible)
- Contracts not deployed (submission says "TBD")
- PoC tests that don't actually run
- Hardcoded dummy findings or gas deltas
- No demo video (or < 2 minutes)
- Absolute machine paths in docs (`./...`)

✅ **MUST HAVES**:
- Both contracts deployed + verified
- 1 real attestation TX on Mantle
- Demo video (>= 2 min, shows paste → audit → PoC → gas delta → on-chain → agent card)
- Open-source code (MIT license)
- No secrets committed

---

## Next Action

1. **Right now**: Read README.md (5 minutes)
2. **Today**: Read ARCHITECTURE.md (30 minutes)
3. **Day 2**: Deploy Phase 1 (follow PHASES.md Phase 1 section)

Then follow PHASES.md Day-by-day.

**Questions?** Refer to HANDOFF.md ("How to Use This Monorepo" section).

---

## Project Status

| Component | Status | Effort to Complete |
|-----------|--------|-------------------|
| Scaffold | ✅ DONE | 0h (you're looking at it) |
| Contracts | ✅ DONE | 0h (ready to deploy) |
| Agent skeleton | ✅ DONE | 0h (structure in place) |
| Frontend skeleton | ✅ DONE | 0h (page routes defined) |
| MCP skeleton | ✅ DONE | 0h (tools defined) |
| Action skeleton | ✅ DONE | 0h (YAML defined) |
| Documentation | ✅ DONE | 0h (5000+ lines) |
| **Total work remaining** | | ~40-50h (Days 2-7) |

Everything is laid out. The execution is on you.

---

**Good luck. Build fast. Win big.** 🚀

**Mantle Turing Test 2026 — AI Awakening.**
