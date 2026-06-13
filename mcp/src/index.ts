/**
 * MantleShield MCP Server
 *
 * Exposes 5 tools via Model Context Protocol (JSON-RPC 2.0) for integration
 * with Claude Code, Cursor, Windsurf, and other MCP-compatible agents.
 *
 * Tools:
 *   audit_contract        - Full security audit with PoC generation
 *   gas_profile           - Gas optimization measurement on Mantle
 *   get_attestation       - Fetch on-chain audit record
 *   challenge_finding     - File an on-chain challenge
 *   get_agent_reputation  - Query ERC-8004 agent reputation
 *
 * Calls the MantleShield Agent REST API (AGENT_API_URL env var, default localhost:3001).
 */
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from '@modelcontextprotocol/sdk/types.js';
import * as dotenv from 'dotenv';

dotenv.config();

const AGENT_API_URL = process.env.AGENT_API_URL ?? 'http://localhost:3001';

// ---------------------------------------------------------------------------
// Helper: call agent API
// ---------------------------------------------------------------------------

async function callAgentAPI(
  method: 'GET' | 'POST',
  path: string,
  body?: Record<string, unknown>,
): Promise<unknown> {
  const url = `${AGENT_API_URL}${path}`;
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(300_000), // 5 min timeout for audit
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw new Error(`Agent API error (${response.status}): ${errText.slice(0, 300)}`);
  }

  return response.json();
}

// ---------------------------------------------------------------------------
// MCP Server setup
// ---------------------------------------------------------------------------

const server = new Server(
  {
    name: 'mcp-mantleshield',
    version: '1.0.0',
  },
  {
    capabilities: {
      tools: {},
    },
  },
);

// ---------------------------------------------------------------------------
// List tools handler
// ---------------------------------------------------------------------------

server.setRequestHandler(ListToolsRequestSchema, async () => ({
  tools: [
    {
      name: 'audit_contract',
      description:
        'Audit a Solidity smart contract for security vulnerabilities and Mantle-specific gas issues. ' +
        'Generates runnable Foundry PoC tests for CRITICAL/HIGH findings. ' +
        'Anchors findings on-chain via AuditAttestation.sol with ERC-8004 reputation staking.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          source: {
            type: 'string',
            description: 'Solidity source code to audit (up to 500KB)',
          },
          skipGasProfiler: {
            type: 'boolean',
            description: 'Skip on-chain gas benchmarking (faster, default false)',
          },
          skipIPFS: {
            type: 'boolean',
            description: 'Skip IPFS report pinning (default false)',
          },
          skipAttestation: {
            type: 'boolean',
            description: 'Skip on-chain attestation (default false)',
          },
          agentId: {
            type: 'string',
            description: 'ERC-8004 agent ID (bigint as string)',
          },
        },
        required: ['source'],
      },
    },
    {
      name: 'gas_profile',
      description:
        'Profile gas optimization opportunities for a Solidity contract. ' +
        'Deploys benchmark contracts to Mantle Sepolia and measures ACTUAL gas savings (not estimates). ' +
        'Returns EigenDA-aware DA layer impact and MNT savings per 1000 calls.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          source: {
            type: 'string',
            description: 'Solidity source code to profile',
          },
        },
        required: ['source'],
      },
    },
    {
      name: 'get_attestation',
      description:
        'Fetch an on-chain audit record from AuditAttestation.sol by audit ID. ' +
        'Returns the full audit record including targetHash, riskScore, pocRoot, and challenge status.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          auditId: {
            type: 'number',
            description: 'Audit ID from AuditAttestation.sol (1-indexed)',
          },
        },
        required: ['auditId'],
      },
    },
    {
      name: 'challenge_finding',
      description:
        'File an on-chain challenge against an audit finding via AuditAttestation.sol. ' +
        'Requires a 32-byte evidence hash. Challenge window is 7 days from attestation. ' +
        'If upheld by adjudicator, the agent\'s ERC-8004 reputation is slashed.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          auditId: {
            type: 'number',
            description: 'Audit ID to challenge',
          },
          evidenceHash: {
            type: 'string',
            description: 'keccak256 hash of dispute evidence (0x-prefixed 32-byte hex)',
          },
        },
        required: ['auditId', 'evidenceHash'],
      },
    },
    {
      name: 'get_agent_reputation',
      description:
        'Query ERC-8004 identity and reputation data for the MantleShield audit agent. ' +
        'Returns agentId, on-chain reputation score, audit count, and service endpoints.',
      inputSchema: {
        type: 'object' as const,
        properties: {
          agentId: {
            type: 'number',
            description: 'ERC-8004 agent ID (default: MantleShield primary agent)',
          },
        },
        required: [],
      },
    },
  ],
}));

// ---------------------------------------------------------------------------
// Tool call handler
// ---------------------------------------------------------------------------

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const { name, arguments: args } = request.params;

  try {
    let result: unknown;

    switch (name) {
      case 'audit_contract': {
        const { source, skipGasProfiler, skipIPFS, skipAttestation, agentId } =
          args as {
            source: string;
            skipGasProfiler?: boolean;
            skipIPFS?: boolean;
            skipAttestation?: boolean;
            agentId?: string;
          };

        if (!source) throw new Error('source is required');

        result = await callAgentAPI('POST', '/audit', {
          source,
          options: {
            skipGasProfiler: skipGasProfiler ?? false,
            skipIPFS: skipIPFS ?? false,
            skipAttestation: skipAttestation ?? false,
            agentId: agentId ? BigInt(agentId).toString() : undefined,
          },
        });
        break;
      }

      case 'gas_profile': {
        const { source } = args as { source: string };
        if (!source) throw new Error('source is required');
        result = await callAgentAPI('POST', '/gas-profile', { source });
        break;
      }

      case 'get_attestation': {
        const { auditId } = args as { auditId: number };
        if (typeof auditId !== 'number') throw new Error('auditId must be a number');
        result = await callAgentAPI('GET', `/attestation/${auditId}`);
        break;
      }

      case 'challenge_finding': {
        const { auditId, evidenceHash } = args as {
          auditId: number;
          evidenceHash: string;
        };
        if (!auditId || !evidenceHash) {
          throw new Error('auditId and evidenceHash are required');
        }
        result = await callAgentAPI('POST', '/challenge', { auditId, evidenceHash });
        break;
      }

      case 'get_agent_reputation': {
        result = await callAgentAPI('GET', '/agent');
        break;
      }

      default:
        throw new Error(`Unknown tool: ${name}`);
    }

    return {
      content: [
        {
          type: 'text' as const,
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  } catch (err) {
    const message = (err as Error).message;
    return {
      content: [
        {
          type: 'text' as const,
          text: `Error: ${message}`,
        },
      ],
      isError: true,
    };
  }
});

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error('MantleShield MCP server running on stdio');
}

main().catch((err) => {
  console.error('MCP server fatal error:', err);
  process.exit(1);
});

export { server };
