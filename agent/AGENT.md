# MantleShield Agent

Mantle-native smart contract security auditor with on-chain PoC proofs and gas delta measurement.

## Quick Start

```bash
# Install deps (from repo root)
npm install

# Copy and fill in env vars
cp agent/.env.example agent/.env
# Edit agent/.env with your keys

# Build TypeScript
cd agent && npm run build

# Start REST API server
npm run serve

# Or run CLI
npx mantleshield --help
```

## CLI Commands

```bash
# Audit a Solidity file (full pipeline)
npx mantleshield audit contracts/MyContract.sol

# Audit without on-chain gas profiler (faster)
npx mantleshield audit contracts/MyContract.sol --no-gas

# Audit without IPFS or on-chain attestation (dry run)
npx mantleshield audit contracts/MyContract.sol --no-ipfs --no-chain

# Gas profile only
npx mantleshield gas-profile contracts/MyContract.sol

# Fetch on-chain audit record
npx mantleshield show 1

# Challenge a finding on-chain
npx mantleshield challenge 1 0xabc123...

# List all 20 Mantle/EigenDA gas rules
npx mantleshield rules

# Start REST API server (default port 3001)
npx mantleshield serve --port 3001
```

## REST API

```bash
# Health check
curl http://localhost:3001/health

# Run audit
curl -X POST http://localhost:3001/audit \
  -H "Content-Type: application/json" \
  -d '{"source": "pragma solidity ^0.8.24; contract Foo { ... }"}'

# Gas profile
curl -X POST http://localhost:3001/gas-profile \
  -H "Content-Type: application/json" \
  -d '{"source": "..."}'

# Get on-chain attestation
curl http://localhost:3001/attestation/1

# Challenge finding
curl -X POST http://localhost:3001/challenge \
  -H "Content-Type: application/json" \
  -d '{"auditId": 1, "evidenceHash": "0xabc..."}'

# Agent identity
curl http://localhost:3001/agent
```

## MCP Server (Claude / Cursor / Windsurf)

The MCP server exposes 5 tools for agent-native workflows.

### Start MCP server

```bash
cd mcp && npm run build && npm start
# OR directly from source:
node mcp/dist/index.js
```

### Configure in Claude Code

Add to `~/.claude/settings.json`:
```json
{
  "mcpServers": {
    "mantleshield": {
      "command": "node",
      "args": ["mcp/dist/index.js"],
      "env": {
        "AGENT_API_URL": "http://localhost:3001"
      }
    }
  }
}
```

### Available MCP Tools

| Tool | Description |
|------|-------------|
| `audit_contract` | Full audit: static analysis + LLM + PoC + gas + on-chain attestation |
| `gas_profile` | Gas profiler: deploy benchmarks, measure actual Mantle gas savings |
| `get_attestation` | Fetch on-chain audit record by ID |
| `challenge_finding` | File on-chain challenge with evidence hash |
| `get_agent_reputation` | Query ERC-8004 agent identity and reputation |

## GitHub Action

```yaml
- name: MantleShield Audit
  uses: mantleshield/audit-action@v1
  with:
    contract-path: contracts/src/MyContract.sol
    severity-threshold: HIGH
    api-endpoint: https://api.mantleshield.xyz
```

## Architecture

```
agent/src/
  index.ts       - Entry point + env validation
  cli.ts         - Commander CLI (mantleshield command)
  server.ts      - Express REST API
  pipeline.ts    - Audit pipeline orchestrator
  slither.ts     - Slither static analysis + AST fallback
  rules.ts       - 20 Mantle/EigenDA gas rules
  llm.ts         - OpenRouter LLM synthesis + PoC generation
  poc.ts         - PoC Foundry test builder + Merkle tree
  profiler.ts    - Gas profiler (deploy + measure + anchor)
  ipfs.ts        - Pinata IPFS pinning
  eip712.ts      - EIP-712 finding signatures
  attestation.ts - On-chain AuditAttestation.sol + GasAttestation.sol
  chain.ts       - viem Mantle Sepolia client
  types.ts       - Shared TypeScript interfaces

mcp/src/
  index.ts       - MCP server (5 tools via @modelcontextprotocol/sdk)

action/
  action.yml     - GitHub Action manifest
```

## Required Environment Variables

| Variable | Required | Description |
|----------|----------|-------------|
| `OPENROUTER_API_KEY` | Yes | LLM synthesis via OpenRouter |
| `MANTLE_RPC_URL` | Yes | Mantle Sepolia RPC (https://rpc.sepolia.mantle.xyz) |
| `AGENT_PRIVATE_KEY` | Yes | Agent hot wallet for signing and transactions |
| `ATTESTATION_ADDR` | For on-chain | AuditAttestation.sol address |
| `GAS_ATTESTATION_ADDR` | For gas profiler | GasAttestation.sol address |
| `PINATA_JWT` | For IPFS | Pinata API JWT |
| `IDENTITY_REGISTRY_ADDR` | Optional | ERC-8004 IdentityRegistry |
| `REPUTATION_REGISTRY_ADDR` | Optional | ERC-8004 ReputationRegistry |
| `AGENT_ID` | Optional | ERC-8004 agentId after registration |
| `OPENROUTER_MODEL` | Optional | Model ID (default: anthropic/claude-sonnet-4) |
| `ALLOWED_ORIGINS` | Recommended | Comma-separated CORS allowlist for the REST API. The server signs attestations and spends the agent wallet, so this must NOT be `*`. Defaults to `http://localhost:3000`. |

See `agent/.env.example` for full list.

## Security Notes

- The REST API enforces a CORS origin allowlist (`ALLOWED_ORIGINS`). Mutating
  endpoints (`POST /audit`, `POST /challenge`) drive the agent wallet, so requests
  from origins outside the allowlist receive no CORS header and are blocked by the
  browser; disallowed preflights are rejected with 403.
- On-chain attestations are EIP-712 signed over every consequential field
  (findings URI, gas attestation id, staked reputation) plus the submitting
  auditor address, and each (agentId, nonce) is single-use, so a published
  signature cannot be replayed or used by a third party.
- The agent's receipt waits retry on transient Mantle RPC indexer lag rather than
  silently dropping an attestation.

## Gas Rules Reference

### G-01 to G-15 (adapted from mantle-audit-assistant, MIT)
- G-01: calldata parameter increases EigenDA posting cost
- G-02: string public state variable — high DA cost
- G-03: String revert costs 40+ calldata bytes — use custom error
- G-04: require() with string message — use custom error
- G-05: block.timestamp — Mantle sequencer can adjust
- G-06: Premature finality assumption — 7-day challenge window
- G-07: SLOAD in loop — cache to reduce DA state diff cost
- G-08: Struct with unoptimized field ordering — pack to save slots
- G-09: Event emitted inside loop — aggregate to batch event
- G-10: Potential reentrancy — external call before state update
- G-11: tx.origin for authorization — use msg.sender
- G-12: Unchecked low-level call return value
- G-13: Pragma < 0.8.0 — no built-in overflow protection
- G-14: Privileged function missing access modifier
- G-15: Large bytes/string — consider EigenDA direct post for blobs > 1KB

### DA-01 to DA-05 (original MantleShield rules)
- DA-01: Large string/bytes in event — post to EigenDA blob instead
- DA-02: Unbounded dynamic array parameter — DA cost scales linearly
- DA-03: Identical event emission in loop — aggregate to batch event
- DA-04: ABI-encoded struct with many small fields — pack before posting
- DA-05: Double DA cost — state written and emitted in same path

## License

MIT
