/**
 * Mantle chain configuration and viem client setup.
 * Reads MANTLE_RPC_URL and AGENT_PRIVATE_KEY from environment.
 */
import { createPublicClient, createWalletClient, http, defineChain } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import * as dotenv from 'dotenv';

dotenv.config();

// ---------------------------------------------------------------------------
// Chain definitions
// ---------------------------------------------------------------------------

export const mantleSepolia = defineChain({
  id: 5003,
  name: 'Mantle Sepolia',
  nativeCurrency: { name: 'MNT', symbol: 'MNT', decimals: 18 },
  rpcUrls: {
    default: { http: ['https://rpc.sepolia.mantle.xyz'] },
    public: { http: ['https://rpc.sepolia.mantle.xyz'] },
  },
  blockExplorers: {
    default: {
      name: 'MantleScan Sepolia',
      url: 'https://sepolia.mantlescan.xyz',
    },
  },
  testnet: true,
});

export const mantleMainnet = defineChain({
  id: 5000,
  name: 'Mantle',
  nativeCurrency: { name: 'MNT', symbol: 'MNT', decimals: 18 },
  rpcUrls: {
    default: { http: ['https://rpc.mantle.xyz'] },
    public: { http: ['https://rpc.mantle.xyz'] },
  },
  blockExplorers: {
    default: {
      name: 'MantleScan',
      url: 'https://mantlescan.xyz',
    },
  },
});

// ---------------------------------------------------------------------------
// Client factories
// ---------------------------------------------------------------------------

function getRpcUrl(): string {
  const rpc = process.env.MANTLE_RPC_URL;
  if (!rpc) {
    throw new Error('MANTLE_RPC_URL is required — set it in .env');
  }
  return rpc;
}

export function getPublicClient() {
  return createPublicClient({
    chain: mantleSepolia,
    transport: http(getRpcUrl()),
  });
}

export function getWalletClient() {
  const privateKey = process.env.AGENT_PRIVATE_KEY;
  if (!privateKey) {
    throw new Error('AGENT_PRIVATE_KEY is required — set it in .env');
  }
  const key = privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`;
  const account = privateKeyToAccount(key as `0x${string}`);
  return createWalletClient({
    account,
    chain: mantleSepolia,
    transport: http(getRpcUrl()),
  });
}

export function getAgentAccount() {
  const privateKey = process.env.AGENT_PRIVATE_KEY;
  if (!privateKey) {
    throw new Error('AGENT_PRIVATE_KEY is required — set it in .env');
  }
  const key = privateKey.startsWith('0x') ? privateKey : `0x${privateKey}`;
  return privateKeyToAccount(key as `0x${string}`);
}

/**
 * Fetch current gas price from Mantle RPC in wei (MNT denomination).
 */
export async function getMantleGasPrice(): Promise<bigint> {
  const client = getPublicClient();
  return client.getGasPrice();
}

// ---------------------------------------------------------------------------
// Retry wrapper for Mantle RPC receipt lag
//
// Mantle's RPC can briefly report a freshly-mined tx as "not found" while the
// indexer catches up. A bare waitForTransactionReceipt throws on these transient
// errors and silently drops attestations. This wrapper retries on the known
// indexer-lag error signatures with exponential backoff before giving up.
// ---------------------------------------------------------------------------

const RPC_LAG_SIGNATURES = [
  'no matching receipts found',
  'could not be found',
  'transaction receipt with hash',
  'missing trie node',
  'transactionreceiptnotfounderror',
];

function isTransientRpcLag(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return RPC_LAG_SIGNATURES.some((sig) => msg.includes(sig));
}

export interface WaitReceiptOptions {
  timeout?: number;     // per-attempt timeout (ms)
  retries?: number;     // number of extra attempts on transient lag
  retryDelayMs?: number; // base backoff (ms), doubled each retry
}

/**
 * waitForTransactionReceipt with retry on transient Mantle indexer lag.
 * Re-throws non-transient errors immediately and the last error after exhausting retries.
 */
export async function waitForReceiptWithRetry(
  hash: `0x${string}`,
  opts: WaitReceiptOptions = {},
) {
  const { timeout = 120_000, retries = 5, retryDelayMs = 2_000 } = opts;
  const publicClient = getPublicClient();

  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await publicClient.waitForTransactionReceipt({ hash, timeout });
    } catch (err) {
      lastErr = err;
      if (!isTransientRpcLag(err) || attempt === retries) {
        throw err;
      }
      const delay = retryDelayMs * 2 ** attempt;
      console.warn(
        `[chain] receipt for ${hash} not yet available (attempt ${attempt + 1}/${retries + 1}), retrying in ${delay}ms`,
      );
      await new Promise((resolve) => globalThis.setTimeout(resolve, delay));
    }
  }
  throw lastErr;
}
