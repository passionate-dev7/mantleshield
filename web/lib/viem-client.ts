// viem public client for Mantle Sepolia — server and client side safe.
// All getLogs calls must be bounded. Use DEPLOY_BLOCK_NUMBER as fromBlock.
// Receipt waits use retryTransactionReceipt which tolerates RPC indexer lag.

import { createPublicClient, http, type PublicClient } from 'viem';
import { mantleSepolia } from './chains';

// Earliest block to scan from — set to contract deploy block to avoid scanning genesis.
// Update NEXT_PUBLIC_DEPLOY_BLOCK_NUMBER in .env after contract deployment.
export const DEPLOY_BLOCK_NUMBER = BigInt(
  process.env.NEXT_PUBLIC_DEPLOY_BLOCK_NUMBER ?? '0',
);

// RedTeamArena deploy block — bounds red-team event scans so the client never scans from
// genesis. Set NEXT_PUBLIC_RED_TEAM_DEPLOY_BLOCK_NUMBER after deploying RedTeamArena.
export const RED_TEAM_DEPLOY_BLOCK_NUMBER = BigInt(
  process.env.NEXT_PUBLIC_RED_TEAM_DEPLOY_BLOCK_NUMBER ?? '0',
);

// Max blocks per getLogs page — keeps RPC requests bounded on Mantle Sepolia.
export const LOG_PAGE_SIZE = BigInt(1000);
export const MAX_LOG_PAGES = 10; // never scan more than 10k blocks from client

let _client: PublicClient | null = null;

export function getPublicClient(): PublicClient {
  if (!_client) {
    _client = createPublicClient({
      chain: mantleSepolia,
      transport: http(
        process.env.NEXT_PUBLIC_MANTLE_RPC_URL ?? 'https://rpc.sepolia.mantle.xyz',
        { retryCount: 3, retryDelay: 800 },
      ),
    });
  }
  return _client;
}

// Retry wrapper for getTransactionReceipt — Mantle Sepolia RPC occasionally
// lags behind indexer. Retries on known transient error messages.
const RECEIPT_RETRY_MESSAGES = [
  'no matching receipts found',
  'could not be found',
  'Transaction receipt with hash',
  'missing trie node',
];

export async function retryGetReceipt(
  hash: `0x${string}`,
  maxAttempts = 12,
  delayMs = 2000,
): Promise<Awaited<ReturnType<PublicClient['getTransactionReceipt']>>> {
  const client = getPublicClient();
  let lastErr: Error | null = null;
  for (let i = 0; i < maxAttempts; i++) {
    try {
      return await client.getTransactionReceipt({ hash });
    } catch (err) {
      lastErr = err as Error;
      const msg = lastErr.message ?? '';
      const isTransient = RECEIPT_RETRY_MESSAGES.some((s) => msg.includes(s));
      if (!isTransient) throw err;
      await sleep(delayMs);
    }
  }
  throw lastErr ?? new Error('getTransactionReceipt: exhausted retries');
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export interface BoundedLogsParams {
  address?: `0x${string}`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  event?: any;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  args?: any;
  fromBlock?: bigint;
  toBlock?: bigint;
}

// Bounded getLogs — caps at MAX_LOG_PAGES * LOG_PAGE_SIZE from DEPLOY_BLOCK_NUMBER.
// Returns flattened log array. Uses `any` to avoid fighting viem's complex overload types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function boundedGetLogs(params: BoundedLogsParams): Promise<any[]> {
  const client = getPublicClient();
  const currentBlock = await client.getBlockNumber();
  const startBlock =
    params.fromBlock != null
      ? params.fromBlock
      : DEPLOY_BLOCK_NUMBER > 0n
      ? DEPLOY_BLOCK_NUMBER
      : currentBlock - LOG_PAGE_SIZE * BigInt(MAX_LOG_PAGES);

  const absoluteFrom = startBlock < currentBlock ? startBlock : currentBlock;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const allLogs: any[] = [];
  let pageFrom = absoluteFrom;
  let pages = 0;

  while (pageFrom <= currentBlock && pages < MAX_LOG_PAGES) {
    const pageTo =
      pageFrom + LOG_PAGE_SIZE - 1n < currentBlock
        ? pageFrom + LOG_PAGE_SIZE - 1n
        : currentBlock;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const logs = await (client as any).getLogs({
      address: params.address,
      event: params.event,
      args: params.args,
      fromBlock: pageFrom,
      toBlock: pageTo,
    });
    allLogs.push(...logs);
    pageFrom = pageTo + 1n;
    pages++;
  }

  return allLogs;
}
