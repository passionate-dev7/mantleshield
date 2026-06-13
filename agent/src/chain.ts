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
