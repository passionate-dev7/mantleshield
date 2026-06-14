/**
 * MantleShield Agent Service — main entry point.
 * Reads config from .env, validates required env vars, starts REST API server.
 */
import * as dotenv from 'dotenv';
import { startServer } from './server.js';

dotenv.config();

export * from './types.js';
export { runAuditPipeline } from './pipeline.js';
export { startServer } from './server.js';

// -------------------------------------------------------------------------
// Validate required environment variables on startup
// -------------------------------------------------------------------------

function validateEnv(): void {
  const required: Record<string, string> = {
    OPENROUTER_API_KEY: 'OpenRouter API key for LLM synthesis',
    MANTLE_RPC_URL: 'Mantle RPC URL (e.g. https://rpc.sepolia.mantle.xyz)',
    AGENT_PRIVATE_KEY: 'Agent hot wallet private key (never commit!)',
  };

  const optional: Record<string, string> = {
    ATTESTATION_ADDR: 'AuditAttestation.sol deployed address',
    GAS_ATTESTATION_ADDR: 'GasAttestation.sol deployed address',
    PINATA_JWT: 'Pinata JWT for IPFS report pinning',
    IDENTITY_REGISTRY_ADDR: 'ERC-8004 IdentityRegistry address',
    REPUTATION_REGISTRY_ADDR: 'ERC-8004 ReputationRegistry address',
    AGENT_ID: 'ERC-8004 agentId after registration',
    OPENROUTER_MODEL: 'OpenRouter model ID (default: meta-llama/llama-3.3-70b-instruct:free)',
    CHAIN_ID: 'Chain ID (default: 5003 for Mantle Sepolia)',
  };

  const missing = Object.entries(required).filter(([k]) => !process.env[k]);
  if (missing.length > 0) {
    console.error('[mantleshield] FATAL: Missing required environment variables:');
    for (const [k, desc] of missing) {
      console.error(`  ${k} — ${desc}`);
    }
    console.error('\nCopy .env.example to .env and fill in values.');
    process.exit(1);
  }

  const missingOptional = Object.entries(optional).filter(([k]) => !process.env[k]);
  if (missingOptional.length > 0) {
    console.warn('[mantleshield] Optional env vars not set (some features will be limited):');
    for (const [k, desc] of missingOptional) {
      console.warn(`  ${k} — ${desc}`);
    }
  }
}

// -------------------------------------------------------------------------
// Main
// -------------------------------------------------------------------------

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'))) {
  validateEnv();
  const port = parseInt(process.env.PORT ?? '3001', 10);
  startServer(port);
}
