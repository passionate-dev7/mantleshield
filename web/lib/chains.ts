import { defineChain } from 'viem';

export const mantleSepolia = defineChain({
  id: 5003,
  name: 'Mantle Sepolia',
  nativeCurrency: { name: 'MNT', symbol: 'MNT', decimals: 18 },
  rpcUrls: {
    default: {
      http: [
        process.env.NEXT_PUBLIC_MANTLE_RPC_URL ?? 'https://rpc.sepolia.mantle.xyz',
      ],
    },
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
  },
  blockExplorers: {
    default: {
      name: 'MantleScan',
      url: 'https://mantlescan.xyz',
    },
  },
});

export const DEPLOY_CHAIN = mantleSepolia;
export const EXPLORER_URL = 'https://sepolia.mantlescan.xyz';
