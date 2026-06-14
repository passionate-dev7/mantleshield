'use client';

import { useAccount, useConnect, useDisconnect } from 'wagmi';
import { injected } from 'wagmi/connectors';
import { truncateAddress } from '../lib/utils';

export function ConnectButton() {
  const { address, isConnected } = useAccount();
  const { connect, isPending } = useConnect();
  const { disconnect } = useDisconnect();

  if (isConnected && address) {
    return (
      <div className="flex items-center gap-2">
        <span className="text-xs text-white/40 hidden sm:block" style={{ fontFamily: 'var(--font-geist-mono), monospace' }}>
          {truncateAddress(address)}
        </span>
        <button
          onClick={() => disconnect()}
          className="text-xs text-white/30 hover:text-white/60 border border-white/10 hover:border-white/20 rounded px-2 py-1 transition-colors"
        >
          Disconnect
        </button>
      </div>
    );
  }

  return (
    <button
      onClick={() => connect({ connector: injected() })}
      disabled={isPending}
      className="text-sm font-medium px-4 py-1.5 rounded-md bg-red-600 hover:bg-red-700 text-white transition-colors disabled:opacity-50"
    >
      {isPending ? 'Connecting...' : 'Connect Wallet'}
    </button>
  );
}
