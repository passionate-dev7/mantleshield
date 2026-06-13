'use client';

import { createConfig, http } from 'wagmi';
import { injected } from 'wagmi/connectors';
import { mantleSepolia } from './chains';

export const wagmiConfig = createConfig({
  chains: [mantleSepolia],
  connectors: [injected()],
  transports: {
    [mantleSepolia.id]: http(
      process.env.NEXT_PUBLIC_MANTLE_RPC_URL ?? 'https://rpc.sepolia.mantle.xyz',
    ),
  },
  ssr: true,
});
