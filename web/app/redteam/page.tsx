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
      <span className="px-2 py-0.5 rounded text-xs font-mono font-medium text-emerald-400 bg-emerald-500/10 border border-emerald-500/20">
        Exploit confirmed on fork
      </span>
    );
  if (status === 3)
    return (
      <span className="px-2 py-0.5 rounded text-xs font-mono font-medium text-red-400 bg-red-500/10 border border-red-500/20">
        False positive slashed
      </span>
    );
  if (status === 1)
    return (
      <span className="px-2 py-0.5 rounded text-xs font-mono font-medium text-amber-400 bg-amber-500/10 border border-amber-500/20">
        Staked awaiting fork verdict
      </span>
    );
  return (
    <span className="px-2 py-0.5 rounded text-xs font-mono text-white/40 bg-white/[0.03] border border-white/[0.08]">
      {label}
    </span>
  );
}

// The on-chain confirmed exploit attestation tx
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
      <div className="border border-amber-500/20 rounded-xl p-6 bg-amber-500/5">
        <p className="text-sm font-medium text-amber-400">RedTeamArena not configured</p>
        <p className="text-xs text-amber-400/60 mt-1">
          Set NEXT_PUBLIC_RED_TEAM_ARENA_ADDR in the frontend env.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6 py-8">
      {/* Header */}
      <div>
        <p className="text-red-500 text-xs font-mono uppercase tracking-widest mb-3">Red-Team Arena</p>
        <h1 className="text-4xl font-semibold text-white mb-3">Adversarial Red-Team Swarm</h1>
        <p className="text-sm text-white/40 max-w-3xl leading-relaxed">
          Staked ERC-8004 sub-agents claim exploits against audited contracts. A fork-exploit
          runner forks Mantle Sepolia at a live block, executes the real Foundry PoC against the
          deployed target, and mints an attestation only when the exploit reproduces and the gas
          is measured on that same block. Sub-agents that file a false positive are slashed.
        </p>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4 hover:bg-white/[0.04] hover:border-white/[0.1] hover:-translate-y-[2px] transition">
          <p className="text-2xl font-mono tabular-nums text-white">{bounties.length}</p>
          <p className="text-xs text-white/40 mt-0.5">total bounties</p>
        </div>
        <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4 hover:bg-white/[0.04] hover:border-white/[0.1] hover:-translate-y-[2px] transition">
          <p className="text-2xl font-mono tabular-nums text-emerald-400">{confirmed}</p>
          <p className="text-xs text-white/40 mt-0.5">exploits confirmed on fork</p>
        </div>
        <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4 hover:bg-white/[0.04] hover:border-white/[0.1] hover:-translate-y-[2px] transition">
          <p className="text-2xl font-mono tabular-nums text-red-400">{slashed}</p>
          <p className="text-xs text-white/40 mt-0.5">false positives slashed</p>
        </div>
        <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4 hover:bg-white/[0.04] hover:border-white/[0.1] hover:-translate-y-[2px] transition">
          <p className="text-2xl font-mono tabular-nums text-white">{formatMNT(slashedPool)}</p>
          <p className="text-xs text-white/40 mt-0.5">in slashed pool</p>
        </div>
      </div>

      {/* Exploit Showcase */}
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
      <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4 text-sm">
        <p className="font-medium text-white/70 mb-3">Live fork-exploit targets (Mantle Sepolia)</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <p className="text-xs text-white/30">Vulnerable target (reentrancy)</p>
            <a
              href={EXPLORER_ADDR_URL(VULNERABLE_VAULT_ADDRESS)}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-xs text-red-400 hover:text-red-300 hover:underline break-all transition-colors"
            >
              {VULNERABLE_VAULT_ADDRESS}
            </a>
          </div>
          <div className="space-y-1">
            <p className="text-xs text-white/30">Safe reference (fix proven by reverting attack)</p>
            <a
              href={EXPLORER_ADDR_URL(SAFE_VAULT_ADDRESS)}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-xs text-emerald-400 hover:text-emerald-300 hover:underline break-all transition-colors"
            >
              {SAFE_VAULT_ADDRESS}
            </a>
          </div>
        </div>
        <p className="text-xs text-white/20 mt-3">
          Arena:{' '}
          <a
            href={EXPLORER_ADDR_URL(RED_TEAM_ARENA_ADDRESS)}
            target="_blank"
            rel="noreferrer"
            className="font-mono text-white/40 hover:text-white/70 hover:underline transition-colors"
          >
            {RED_TEAM_ARENA_ADDRESS}
          </a>{' '}
          · min stake {formatMNT(minStake)}
        </p>
      </div>

      {loading && (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 bg-white/[0.02] rounded-xl" />
          ))}
        </div>
      )}

      {error && (
        <div className="border border-red-500/20 rounded-xl p-6 bg-red-500/5">
          <p className="text-sm text-red-400 font-medium">Failed to load red-team arena</p>
          <p className="text-xs text-red-400/60 mt-1">{error}</p>
        </div>
      )}

      {!loading && !error && bounties.length === 0 && (
        <div className="text-center py-20 text-white/20 border border-white/[0.06] rounded-xl bg-white/[0.01]">
          <p className="text-lg font-medium mb-1">No exploit bounties yet</p>
          <p className="text-sm">Run the red-team seed to stake a claim and run the fork exploit.</p>
        </div>
      )}

      {/* Bounty cards */}
      {!loading && !error && bounties.length > 0 && (
        <div className="space-y-3">
          {bounties.map((b) => (
            <div
              key={b.bountyId.toString()}
              className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4 hover:bg-white/[0.04] hover:border-white/[0.1] hover:-translate-y-[2px] transition"
            >
              <div className="flex items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-white">Bounty #{b.bountyId.toString()}</span>
                    {statusBadge(b.status)}
                  </div>
                  <p className="text-xs text-white/30 mt-1">
                    Audit #{b.auditId.toString()} · ERC-8004 agent #{b.agentId.toString()} ·{' '}
                    red-teamer{' '}
                    <a
                      href={EXPLORER_ADDR_URL(b.redTeamer)}
                      target="_blank"
                      rel="noreferrer"
                      className="font-mono text-white/50 hover:text-white/70 hover:underline transition-colors"
                    >
                      {truncateAddress(b.redTeamer)}
                    </a>
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-sm font-mono tabular-nums text-white">{formatMNT(minStake)}</p>
                  <p className="text-xs text-white/30">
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
                    <p className="text-xs text-white/30">Fork block</p>
                    <p className="font-mono tabular-nums text-white/70">{b.forkBlock.toString()}</p>
                  </div>
                  <div>
                    <p className="text-xs text-white/30">Measured exploit gas</p>
                    <p className="font-mono tabular-nums text-emerald-400 font-medium">
                      {b.gasUsedExploit.toLocaleString()}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-white/30">Claimed gas</p>
                    <p className="font-mono tabular-nums text-white/60">{b.claimedGas.toLocaleString()}</p>
                  </div>
                  <div>
                    <p className="text-xs text-white/30">Safe path</p>
                    <p className="font-mono text-white/70">
                      {b.safePathReverted ? 'reverts (fix valid)' : 'not proven'}
                    </p>
                  </div>
                </div>
              )}

              {/* Proof hashes */}
              <div className="mt-3 pt-3 border-t border-white/[0.04] text-xs text-white/30 space-y-1">
                <p>
                  PoC leaf:{' '}
                  <span className="font-mono text-white/50">{truncateHash(b.pocLeaf)}</span>
                </p>
                {b.forkRunHash !==
                  '0x0000000000000000000000000000000000000000000000000000000000000000' && (
                  <p>
                    Fork-run proof:{' '}
                    <span className="font-mono text-white/50">{truncateHash(b.forkRunHash)}</span>
                    {b.verdictTimestamp > 0n && (
                      <span className="text-white/20"> · {formatTimestamp(b.verdictTimestamp)}</span>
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
        <div className="bg-white/[0.01] border border-white/[0.06] rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-white/[0.06]">
            <p className="font-medium text-white/70 text-sm">On-chain event feed</p>
          </div>
          <div className="divide-y divide-white/[0.04]">
            {events.map((e, i) => (
              <a
                key={`${e.txHash}-${i}`}
                href={EXPLORER_TX_URL(e.txHash)}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-between px-4 py-2.5 hover:bg-white/[0.02] text-sm transition-colors"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={
                      e.kind === 'confirmed'
                        ? 'text-emerald-400 font-medium'
                        : e.kind === 'false-positive'
                        ? 'text-red-400 font-medium'
                        : 'text-amber-400 font-medium'
                    }
                  >
                    {e.kind === 'confirmed'
                      ? 'Exploit confirmed'
                      : e.kind === 'false-positive'
                      ? 'False positive slashed'
                      : 'Exploit staked'}
                  </span>
                  <span className="text-white/30">
                    bounty #{e.bountyId.toString()} · agent #{e.agentId.toString()}
                    {e.kind === 'confirmed' && e.gasUsedExploit != null && (
                      <span> · {e.gasUsedExploit.toLocaleString()} gas @ block {e.forkBlock?.toString()}</span>
                    )}
                    {e.kind === 'false-positive' && e.slashedStake != null && (
                      <span> · {formatMNT(e.slashedStake)} slashed</span>
                    )}
                  </span>
                </div>
                <span className="font-mono text-xs text-white/30">{truncateHash(e.txHash)}</span>
              </a>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
