'use client';

import { useEffect, useState } from 'react';
import {
  fetchAllRedTeamBounties,
  fetchRedTeamSlashedPool,
  fetchRedTeamMinStake,
  fetchRedTeamEvents,
} from '../../lib/chain-reads';
import type { RedTeamBounty, RedTeamEvent } from '../../lib/types';
import { RED_TEAM_STATUS_LABELS } from '../../lib/types';
import {
  RED_TEAM_ARENA_ADDRESS,
  VULNERABLE_VAULT_ADDRESS,
  SAFE_VAULT_ADDRESS,
  isRedTeamArenaDeployed,
  EXPLORER_TX_URL,
  EXPLORER_ADDR_URL,
} from '../../lib/contracts';
import { truncateHash, truncateAddress, formatMNT, formatTimestamp } from '../../lib/utils';
import { ExploitShowcase } from '../../components/ExploitShowcase';

function statusBadge(status: number) {
  const label = RED_TEAM_STATUS_LABELS[status] ?? 'Unknown';
  if (status === 2)
    return (
      <span className="px-2 py-0.5 rounded text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200">
        Exploit confirmed on fork
      </span>
    );
  if (status === 3)
    return (
      <span className="px-2 py-0.5 rounded text-xs font-semibold text-red-700 bg-red-50 border border-red-200">
        False positive — slashed
      </span>
    );
  if (status === 1)
    return (
      <span className="px-2 py-0.5 rounded text-xs font-semibold text-amber-700 bg-amber-50 border border-amber-200">
        Staked — awaiting fork verdict
      </span>
    );
  return <span className="px-2 py-0.5 rounded text-xs text-gray-500 bg-gray-50 border border-gray-200">{label}</span>;
}

// The on-chain confirmed exploit attestation tx — minted when the fork runner called
// confirmExploit() after reproducing the reentrancy drain at block 39933965.
const CONFIRMED_EXPLOIT_TX = '0x875c44850d2f2add29b04ad7e00df8cf6856b79370220b13c060ca3870692ec4' as const;

export default function RedTeamPage() {
  const [bounties, setBounties] = useState<RedTeamBounty[]>([]);
  const [events, setEvents] = useState<RedTeamEvent[]>([]);
  const [slashedPool, setSlashedPool] = useState<bigint>(0n);
  const [minStake, setMinStake] = useState<bigint>(0n);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [b, pool, stake, evts] = await Promise.all([
          fetchAllRedTeamBounties(),
          fetchRedTeamSlashedPool(),
          fetchRedTeamMinStake(),
          fetchRedTeamEvents(40),
        ]);
        if (!cancelled) {
          setBounties(b);
          setSlashedPool(pool);
          setMinStake(stake);
          setEvents(evts);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const confirmed = bounties.filter((b) => b.status === 2).length;
  const slashed = bounties.filter((b) => b.status === 3).length;

  if (!isRedTeamArenaDeployed) {
    return (
      <div className="border border-amber-200 rounded-lg p-6 bg-amber-50">
        <p className="text-sm font-semibold text-amber-800">RedTeamArena not configured</p>
        <p className="text-xs text-amber-700 mt-1">
          Set NEXT_PUBLIC_RED_TEAM_ARENA_ADDR in the frontend env.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-gray-900">Adversarial Red-Team Swarm</h1>
        <p className="text-sm text-gray-500 mt-1 max-w-3xl">
          Staked ERC-8004 sub-agents claim exploits against audited contracts. A fork-exploit
          runner forks Mantle Sepolia at a live block, executes the real Foundry PoC against the
          deployed target, and mints an attestation only when the exploit reproduces and the gas
          is measured on that same block. Sub-agents that file a false positive are slashed.
        </p>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="border border-gray-200 rounded-lg bg-white p-4">
          <p className="text-2xl font-bold text-gray-900">{bounties.length}</p>
          <p className="text-xs text-gray-500 mt-0.5">total bounties</p>
        </div>
        <div className="border border-gray-200 rounded-lg bg-white p-4">
          <p className="text-2xl font-bold text-emerald-600">{confirmed}</p>
          <p className="text-xs text-gray-500 mt-0.5">exploits confirmed on fork</p>
        </div>
        <div className="border border-gray-200 rounded-lg bg-white p-4">
          <p className="text-2xl font-bold text-red-600">{slashed}</p>
          <p className="text-xs text-gray-500 mt-0.5">false positives slashed</p>
        </div>
        <div className="border border-gray-200 rounded-lg bg-white p-4">
          <p className="text-2xl font-bold text-mantle-700">{formatMNT(slashedPool)}</p>
          <p className="text-xs text-gray-500 mt-0.5">in slashed pool</p>
        </div>
      </div>

      {/* Exploit Showcase — shown when a confirmed exploit exists on chain */}
      {!loading && !error && bounties.some((b) => b.status === 2) && (() => {
        const confirmedBounty = bounties.find((b) => b.status === 2)!;
        return (
          <ExploitShowcase
            bountyId={confirmedBounty.bountyId}
            forkBlock={confirmedBounty.forkBlock}
            gasUsedExploit={confirmedBounty.gasUsedExploit}
            safePathReverted={confirmedBounty.safePathReverted}
            forkRunHash={confirmedBounty.forkRunHash}
            verdictTxHash={CONFIRMED_EXPLOIT_TX}
            verdictTimestamp={confirmedBounty.verdictTimestamp}
            claimedGas={confirmedBounty.claimedGas}
          />
        );
      })()}

      {/* Targets */}
      <div className="border border-gray-200 rounded-lg bg-white p-4 text-sm">
        <p className="font-semibold text-gray-900 mb-2">Live fork-exploit targets (Mantle Sepolia)</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <p className="text-xs text-gray-500">Vulnerable target (reentrancy)</p>
            <a
              href={EXPLORER_ADDR_URL(VULNERABLE_VAULT_ADDRESS)}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-xs text-mantle-700 hover:underline break-all"
            >
              {VULNERABLE_VAULT_ADDRESS}
            </a>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-gray-500">Safe reference (fix proven by reverting attack)</p>
            <a
              href={EXPLORER_ADDR_URL(SAFE_VAULT_ADDRESS)}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-xs text-mantle-700 hover:underline break-all"
            >
              {SAFE_VAULT_ADDRESS}
            </a>
          </div>
        </div>
        <p className="text-xs text-gray-400 mt-3">
          Arena:{' '}
          <a
            href={EXPLORER_ADDR_URL(RED_TEAM_ARENA_ADDRESS)}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-mantle-700 hover:underline"
          >
            {RED_TEAM_ARENA_ADDRESS}
          </a>{' '}
          · min stake {formatMNT(minStake)}
        </p>
      </div>

      {loading && (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 bg-gray-100 rounded-lg" />
          ))}
        </div>
      )}

      {error && (
        <div className="border border-red-200 rounded-lg p-6 bg-red-50">
          <p className="text-sm text-red-700 font-semibold">Failed to load red-team arena</p>
          <p className="text-xs text-red-600 mt-1">{error}</p>
        </div>
      )}

      {!loading && !error && bounties.length === 0 && (
        <div className="text-center py-16 text-gray-500 border border-gray-200 rounded-lg bg-white">
          <p className="text-lg font-medium mb-1">No exploit bounties yet</p>
          <p className="text-sm">Run the red-team seed to stake a claim and run the fork exploit.</p>
        </div>
      )}

      {/* Bounty cards */}
      {!loading && !error && bounties.length > 0 && (
        <div className="space-y-3">
          {bounties.map((b) => (
            <div key={b.bountyId.toString()} className="border border-gray-200 rounded-lg bg-white p-4">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-gray-900">Bounty #{b.bountyId.toString()}</span>
                    {statusBadge(b.status)}
                  </div>
                  <p className="text-xs text-gray-500 mt-1">
                    Audit #{b.auditId.toString()} · ERC-8004 agent #{b.agentId.toString()} ·{' '}
                    red-teamer{' '}
                    <a
                      href={EXPLORER_ADDR_URL(b.redTeamer)}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-mantle-700 hover:underline"
                    >
                      {truncateAddress(b.redTeamer)}
                    </a>
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-semibold text-gray-900">{formatMNT(minStake)}</p>
                  <p className="text-xs text-gray-500">
                    {b.status === 2
                      ? 'stake returned'
                      : b.status === 3
                      ? 'stake slashed'
                      : 'staked (escrowed)'}
                  </p>
                </div>
              </div>

              {/* Verdict detail */}
              {b.status === 2 && (
                <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-3 text-sm">
                  <div>
                    <p className="text-xs text-gray-500">Fork block</p>
                    <p className="font-mono text-gray-900">{b.forkBlock.toString()}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Measured exploit gas</p>
                    <p className="font-mono text-emerald-700 font-semibold">
                      {b.gasUsedExploit.toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Claimed gas</p>
                    <p className="font-mono text-gray-700">{b.claimedGas.toLocaleString()}</p>
                  </div>
                  <div>
                    <p className="text-xs text-gray-500">Safe path</p>
                    <p className="font-mono text-gray-900">
                      {b.safePathReverted ? 'reverts (fix valid)' : 'not proven'}
                    </p>
                  </div>
                </div>
              )}

              {/* Proof hashes */}
              <div className="mt-3 pt-3 border-t border-gray-100 text-xs text-gray-500 space-y-1">
                <p>
                  PoC leaf:{' '}
                  <span className="font-mono text-gray-700">{truncateHash(b.pocLeaf)}</span>
                </p>
                {b.forkRunHash !==
                  '0x0000000000000000000000000000000000000000000000000000000000000000' && (
                  <p>
                    Fork-run proof:{' '}
                    <span className="font-mono text-gray-700">{truncateHash(b.forkRunHash)}</span>
                    {b.verdictTimestamp > 0n && (
                      <span className="text-gray-400"> · {formatTimestamp(b.verdictTimestamp)}</span>
                    )}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Event feed */}
      {!loading && events.length > 0 && (
        <div className="border border-gray-200 rounded-lg bg-white">
          <div className="px-4 py-3 border-b border-gray-100">
            <p className="font-semibold text-gray-900 text-sm">On-chain event feed</p>
          </div>
          <div className="divide-y divide-gray-100">
            {events.map((e, i) => (
              <a
                key={`${e.txHash}-${i}`}
                href={EXPLORER_TX_URL(e.txHash)}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between px-4 py-2.5 hover:bg-gray-50 text-sm"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={
                      e.kind === 'confirmed'
                        ? 'text-emerald-600 font-medium'
                        : e.kind === 'false-positive'
                        ? 'text-red-600 font-medium'
                        : 'text-amber-600 font-medium'
                    }
                  >
                    {e.kind === 'confirmed'
                      ? 'Exploit confirmed'
                      : e.kind === 'false-positive'
                      ? 'False positive slashed'
                      : 'Exploit staked'}
                  </span>
                  <span className="text-gray-500">
                    bounty #{e.bountyId.toString()} · agent #{e.agentId.toString()}
                    {e.kind === 'confirmed' && e.gasUsedExploit != null && (
                      <span> · {e.gasUsedExploit.toLocaleString()} gas @ block {e.forkBlock?.toString()}</span>
                    )}
                    {e.kind === 'false-positive' && e.slashedStake != null && (
                      <span> · {formatMNT(e.slashedStake)} slashed</span>
                    )}
                  </span>
                </div>
                <span className="font-mono text-xs text-mantle-700">{truncateHash(e.txHash)}</span>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
