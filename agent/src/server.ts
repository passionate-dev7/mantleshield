/**
 * MantleShield REST API server.
 * Exposes the audit pipeline as HTTP endpoints for the frontend and MCP server.
 *
 * POST /audit            - Run full audit pipeline on Solidity source
 * POST /gas-profile      - Run gas profiler only
 * GET  /attestation/:id  - Fetch on-chain audit record
 * POST /challenge        - Challenge a finding on-chain
 * GET  /health           - Health check
 * GET  /agent            - ERC-8004 agent info
 */
import express from 'express';
import * as dotenv from 'dotenv';
import { getAuditRecord, challengeFinding } from './attestation.js';
import { runAuditPipeline } from './pipeline.js';
import { profileGas } from './profiler.js';
import { runMantleRules } from './rules.js';
import { keccak256 } from 'viem';
import type { PipelineOptions } from './pipeline.js';

dotenv.config();

const app = express();
app.use(express.json({ limit: '2mb' }));

// ---------------------------------------------------------------------------
// CORS allowlist
//
// This backend signs EIP-712 attestations and spends the agent's testnet MNT
// (POST /audit, POST /challenge). A wildcard origin would let any website drive
// those mutating endpoints from a victim's browser. Origins are read from
// ALLOWED_ORIGINS (comma-separated). Reads (/health, /agent) are always allowed;
// requests from a disallowed origin get no CORS header and are blocked by the browser.
// ---------------------------------------------------------------------------

function getAllowedOrigins(): string[] {
  const raw = process.env.ALLOWED_ORIGINS ?? 'http://localhost:3000';
  return raw
    .split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0);
}

app.use((req, res, next) => {
  const allowed = getAllowedOrigins();
  const origin = req.headers.origin;

  if (origin && allowed.includes(origin)) {
    res.header('Access-Control-Allow-Origin', origin);
    res.header('Vary', 'Origin');
  }
  res.header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Content-Type,Authorization');

  if (req.method === 'OPTIONS') {
    // Reject preflight from disallowed origins so mutating endpoints are not exposed.
    if (origin && !allowed.includes(origin)) {
      res.sendStatus(403);
      return;
    }
    res.sendStatus(204);
    return;
  }
  next();
});

// ---------------------------------------------------------------------------
// GET /health
// ---------------------------------------------------------------------------

app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    version: '1.0.0',
    service: 'mantleshield-agent',
    timestamp: new Date().toISOString(),
    env: {
      openrouter: !!process.env.OPENROUTER_API_KEY,
      mantle_rpc: !!process.env.MANTLE_RPC_URL,
      agent_key: !!process.env.AGENT_PRIVATE_KEY,
      attestation: !!process.env.ATTESTATION_ADDR,
      gas_attestation: !!process.env.GAS_ATTESTATION_ADDR,
      ipfs: !!process.env.PINATA_JWT,
    },
  });
});

// ---------------------------------------------------------------------------
// GET /agent
// ---------------------------------------------------------------------------

app.get('/agent', (_req, res) => {
  res.json({
    name: 'MantleShield',
    description: 'Mantle-native smart contract auditor with on-chain PoC proofs and gas delta measurement',
    agentId: process.env.AGENT_ID ?? '0',
    identityRegistry: process.env.IDENTITY_REGISTRY_ADDR ?? '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432',
    reputationRegistry: process.env.REPUTATION_REGISTRY_ADDR ?? '0x8004BAa17C55a88189AE136b182e5fdA19dE9b63',
    attestationContract: process.env.ATTESTATION_ADDR ?? 'not deployed',
    gasAttestationContract: process.env.GAS_ATTESTATION_ADDR ?? 'not deployed',
    chain: 'Mantle Sepolia (5003)',
    services: [
      { name: 'REST API', endpoint: '/audit' },
      { name: 'MCP Server', endpoint: '/mcp' },
    ],
  });
});

// ---------------------------------------------------------------------------
// POST /audit
// ---------------------------------------------------------------------------

app.post('/audit', async (req, res) => {
  const { source, options } = req.body as {
    source?: string;
    options?: PipelineOptions;
  };

  if (!source || typeof source !== 'string') {
    res.status(400).json({ error: 'source (Solidity code string) is required' });
    return;
  }

  if (source.length > 500_000) {
    res.status(400).json({ error: 'source exceeds 500KB limit' });
    return;
  }

  try {
    const report = await runAuditPipeline(source, options ?? {});

    // Expose the on-chain audit id under both `onChainAuditId` and the `auditId`
    // alias the frontend reads, so the paste -> audit -> view flow links correctly.
    const responseBody = {
      ...report,
      auditId: report.onChainAuditId?.toString(),
    };

    // Serialize BigInts for JSON
    res.json(JSON.parse(
      JSON.stringify(responseBody, (_key, value) =>
        typeof value === 'bigint' ? value.toString() : value,
      ),
    ));
  } catch (err) {
    const message = (err as Error).message;
    console.error('[server] /audit error:', message);
    res.status(500).json({ error: message });
  }
});

// ---------------------------------------------------------------------------
// POST /gas-profile
// ---------------------------------------------------------------------------

app.post('/gas-profile', async (req, res) => {
  const { source } = req.body as { source?: string };

  if (!source || typeof source !== 'string') {
    res.status(400).json({ error: 'source is required' });
    return;
  }

  try {
    const findings = runMantleRules(source);
    const targetHash = keccak256(new TextEncoder().encode(source));
    const gasResults = await profileGas(findings, targetHash);

    res.json(JSON.parse(
      JSON.stringify(gasResults, (_key, value) =>
        typeof value === 'bigint' ? value.toString() : value,
      ),
    ));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ---------------------------------------------------------------------------
// GET /attestation/:id
// ---------------------------------------------------------------------------

app.get('/attestation/:id', async (req, res) => {
  const auditId = parseInt(req.params.id, 10);
  if (isNaN(auditId) || auditId < 0) {
    res.status(400).json({ error: 'Invalid audit ID' });
    return;
  }

  try {
    const record = await getAuditRecord(BigInt(auditId));
    res.json(JSON.parse(
      JSON.stringify(record, (_key, value) =>
        typeof value === 'bigint' ? value.toString() : value,
      ),
    ));
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ---------------------------------------------------------------------------
// POST /challenge
// ---------------------------------------------------------------------------

app.post('/challenge', async (req, res) => {
  const { auditId, evidenceHash } = req.body as {
    auditId?: number | string;
    evidenceHash?: string;
  };

  if (!auditId || !evidenceHash) {
    res.status(400).json({ error: 'auditId and evidenceHash are required' });
    return;
  }

  if (!/^0x[a-fA-F0-9]{64}$/.test(evidenceHash)) {
    res.status(400).json({ error: 'evidenceHash must be a 0x-prefixed 32-byte hex string' });
    return;
  }

  try {
    const txHash = await challengeFinding(
      BigInt(auditId),
      evidenceHash as `0x${string}`,
    );
    res.json({ txHash });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// ---------------------------------------------------------------------------
// Start server
// ---------------------------------------------------------------------------

export function startServer(port = 3001): void {
  const requiredEnvVars = ['OPENROUTER_API_KEY', 'MANTLE_RPC_URL', 'AGENT_PRIVATE_KEY'];
  const missing = requiredEnvVars.filter((k) => !process.env[k]);
  if (missing.length > 0) {
    throw new Error(`Missing required environment variables: ${missing.join(', ')}`);
  }

  app.listen(port, () => {
    console.log(`MantleShield Agent API listening on port ${port}`);
    console.log(`  Health: http://localhost:${port}/health`);
    console.log(`  Audit:  POST http://localhost:${port}/audit`);
  });
}

export { app };
