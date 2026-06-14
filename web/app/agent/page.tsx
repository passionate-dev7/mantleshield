'use client';

import { useEffect, useState } from 'react';
import {
  fetchAgentIsRegistered,
  fetchAgentWallet,
  fetchAgentMetadataURI,
  fetchReputationScore,
  fetchFeedbackCount,
  fetchRepFeedbackEvents,
  fetchAuditCount,
} from '../../lib/chain-reads';
import { AGENT_ID, IDENTITY_REGISTRY_ADDRESS, REPUTATION_REGISTRY_ADDRESS, EXPLORER_ADDR_URL, EXPLORER_TX_URL } from '../../lib/contracts';
import type { RepFeedbackEvent } from '../../lib/types';
import { truncateAddress, truncateHash } from '../../lib/utils';
import { FeedbackButton } from '../../components/FeedbackButton';

interface AgentState {
  registered: boolean;
  wallet: `0x${string}` | null;
  metadataURI: string;
  score: bigint;
  feedbackCount: bigint;
  auditCount: bigint;
  feedbackEvents: RepFeedbackEvent[];
}

export default function AgentPage() {
  const [state, setState] = useState<AgentState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const registered = await fetchAgentIsRegistered(AGENT_ID);
        const [wallet, metadataURI, score, feedbackCount, auditCount, feedbackEvents] = await Promise.all([
          registered ? fetchAgentWallet(AGENT_ID) : Promise.resolve('0x0000000000000000000000000000000000000000' as `0x${string}`),
          registered ? fetchAgentMetadataURI(AGENT_ID) : Promise.resolve(''),
          fetchReputationScore(AGENT_ID),
          fetchFeedbackCount(AGENT_ID),
          fetchAuditCount(),
          fetchRepFeedbackEvents(AGENT_ID, 30),
        ]);
        if (!cancelled) {
          setState({ registered, wallet: registered ? wallet : null, metadataURI, score, feedbackCount, auditCount, feedbackEvents });
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, []);

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse max-w-3xl py-8">
        <div className="h-48 bg-white/[0.02] rounded-xl" />
        <div className="h-48 bg-white/[0.02] rounded-xl" />
      </div>
    );
  }

  if (error) {
    return (
      <div className="border border-red-500/20 rounded-xl p-6 bg-red-500/5 max-w-xl">
        <p className="text-sm font-medium text-red-400">Failed to load agent data</p>
        <p className="text-xs text-red-400/60 mt-1">{error}</p>
      </div>
    );
  }

  if (!state) return null;

  const scoreNum = Number(state.score);
  const scoreColor =
    scoreNum >= 80 ? 'text-emerald-400' :
    scoreNum >= 40 ? 'text-white' :
    scoreNum >= 0 ? 'text-amber-400' :
    'text-red-400';

  return (
    <div className="space-y-6 max-w-3xl py-8">
      <div>
        <p className="text-red-500 text-xs font-mono uppercase tracking-widest mb-3">ERC-8004 Identity</p>
        <h1 className="text-4xl font-semibold text-white">Agent Identity</h1>
        <p className="text-sm text-white/40 mt-1">
          MantleShield ERC-8004 on-chain identity and reputation record
        </p>
      </div>

      {/* Identity card */}
      <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl overflow-hidden">
        {/* Card header section */}
        <div className="border-b border-white/[0.06] px-6 py-5">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="w-1.5 h-1.5 bg-emerald-400 rounded-full animate-pulse" />
                <span
                  className="text-xs text-white/30"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  {state.registered ? 'ERC-8004 Registered' : 'Not registered on-chain'}
                </span>
              </div>
              <h2 className="text-2xl font-semibold text-white">MantleShield</h2>
              <p className="text-white/40 text-sm mt-0.5">
                Mantle-native smart contract auditor
              </p>
            </div>
            <div className="text-right">
              <p className="text-xs text-white/30" style={{ fontFamily: 'var(--font-geist-mono), monospace' }}>Agent ID</p>
              <p
                className="text-4xl text-white/25"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              >
                {AGENT_ID.toString()}
              </p>
            </div>
          </div>
        </div>

        {/* Stats row */}
        <div className="grid grid-cols-3 divide-x divide-white/[0.06] border-b border-white/[0.06]">
          <div className="p-4 text-center">
            <p className={`text-2xl font-mono tabular-nums ${scoreColor}`}>{scoreNum}</p>
            <p className="text-xs text-white/30 mt-0.5">Reputation score</p>
          </div>
          <div className="p-4 text-center">
            <p className="text-2xl font-mono tabular-nums text-white">{state.auditCount.toString()}</p>
            <p className="text-xs text-white/30 mt-0.5">Audits performed</p>
          </div>
          <div className="p-4 text-center">
            <p className="text-2xl font-mono tabular-nums text-white">{state.feedbackCount.toString()}</p>
            <p className="text-xs text-white/30 mt-0.5">Feedback received</p>
          </div>
        </div>

        {/* Details */}
        <div className="p-5 space-y-3 text-sm">
          <DetailRow label="Identity Registry">
            <a
              href={EXPLORER_ADDR_URL(IDENTITY_REGISTRY_ADDRESS)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-red-400 hover:text-red-300 hover:underline text-xs transition-colors"
            >
              {IDENTITY_REGISTRY_ADDRESS}
            </a>
          </DetailRow>
          <DetailRow label="Reputation Registry">
            <a
              href={EXPLORER_ADDR_URL(REPUTATION_REGISTRY_ADDRESS)}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono text-red-400 hover:text-red-300 hover:underline text-xs transition-colors"
            >
              {REPUTATION_REGISTRY_ADDRESS}
            </a>
          </DetailRow>
          {state.wallet && state.wallet !== '0x0000000000000000000000000000000000000000' && (
            <DetailRow label="Agent wallet">
              <a
                href={EXPLORER_ADDR_URL(state.wallet)}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-red-400 hover:text-red-300 hover:underline text-xs transition-colors"
              >
                {state.wallet}
              </a>
            </DetailRow>
          )}
          {state.metadataURI && (
            <DetailRow label="Metadata URI">
              <span className="text-xs font-mono text-white/40 break-all">{state.metadataURI}</span>
            </DetailRow>
          )}
          <DetailRow label="Services">
            <div className="space-y-1">
              {process.env.NEXT_PUBLIC_AGENT_API_URL ? (
                <a
                  href={`${process.env.NEXT_PUBLIC_AGENT_API_URL}/audit`}
                  className="block text-xs text-red-400 hover:text-red-300 hover:underline transition-colors"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  A2A: {process.env.NEXT_PUBLIC_AGENT_API_URL}/audit
                </a>
              ) : (
                <span className="block text-xs text-white/20 italic">
                  Agent API: not deployed (set NEXT_PUBLIC_AGENT_API_URL)
                </span>
              )}
              {process.env.NEXT_PUBLIC_MCP_URL ? (
                <a
                  href={`${process.env.NEXT_PUBLIC_MCP_URL}/mcp`}
                  className="block text-xs text-red-400 hover:text-red-300 hover:underline transition-colors"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  MCP: {process.env.NEXT_PUBLIC_MCP_URL}/mcp
                </a>
              ) : (
                <span className="block text-xs text-white/20 italic">
                  MCP: not deployed (set NEXT_PUBLIC_MCP_URL)
                </span>
              )}
            </div>
          </DetailRow>
          <DetailRow label="Trust model">
            <div className="flex gap-2">
              <span className="text-xs px-2 py-0.5 bg-white/[0.03] text-white/50 border border-white/[0.08] rounded font-mono">reputation</span>
              <span className="text-xs px-2 py-0.5 bg-white/[0.03] text-white/50 border border-white/[0.08] rounded font-mono">stake</span>
            </div>
          </DetailRow>
        </div>
      </div>

      {/* Reputation staking explainer */}
      <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4 text-xs text-white/40">
        <p className="font-medium text-white/60 mb-2 text-sm">How reputation staking works</p>
        <ul className="space-y-1.5 leading-relaxed list-disc list-inside">
          <li>Each CRITICAL finding stakes 10 reputation points from the agent&apos;s ERC-8004 score.</li>
          <li>Anyone can file a <code className="text-white/60 bg-white/[0.04] px-0.5 rounded">challengeFinding</code> within 7 days of attestation.</li>
          <li>An adjudicator agent reviews the evidence and calls <code className="text-white/60 bg-white/[0.04] px-0.5 rounded">resolveChallenge</code>.</li>
          <li>False positive confirmed: agent&apos;s reputation decremented by staked amount.</li>
          <li>Finding upheld: challenger&apos;s reputation is decremented instead.</li>
        </ul>
      </div>

      {/* Give feedback */}
      <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-5">
        <h3 className="text-sm font-medium text-white/70 mb-3">Submit on-chain feedback</h3>
        <p className="text-xs text-white/30 mb-4">
          Feedback calls <code className="text-white/50 bg-white/[0.04] px-1 rounded">giveFeedback</code> on the ERC-8004
          Reputation Registry directly from your wallet.
        </p>
        <FeedbackButton agentId={AGENT_ID} />
      </div>

      {/* Reputation history */}
      {state.feedbackEvents.length > 0 && (
        <div className="bg-white/[0.01] border border-white/[0.06] rounded-xl overflow-hidden">
          <div className="px-5 py-3 border-b border-white/[0.06]">
            <h3 className="text-sm font-medium text-white/70">Reputation history</h3>
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/[0.06]">
                <th
                  className="text-left px-4 py-2 text-xs text-white/30 uppercase tracking-wide"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  Block
                </th>
                <th
                  className="text-left px-4 py-2 text-xs text-white/30 uppercase tracking-wide"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  Reviewer
                </th>
                <th
                  className="text-center px-4 py-2 text-xs text-white/30 uppercase tracking-wide"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  Score
                </th>
                <th
                  className="text-left px-4 py-2 text-xs text-white/30 uppercase tracking-wide"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  Tag
                </th>
                <th
                  className="text-right px-4 py-2 text-xs text-white/30 uppercase tracking-wide"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  Tx
                </th>
              </tr>
            </thead>
            <tbody>
              {state.feedbackEvents.map((evt, i) => {
                const scoreN = Number(evt.score);
                const scolor = scoreN > 0 ? 'text-emerald-400' : scoreN < 0 ? 'text-red-400' : 'text-white/40';
                return (
                  <tr key={i} className="border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors">
                    <td className="px-4 py-2">
                      <span className="font-mono text-xs text-white/40">
                        {evt.blockNumber.toString()}
                      </span>
                    </td>
                    <td className="px-4 py-2">
                      <a
                        href={EXPLORER_ADDR_URL(evt.reviewer)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-xs text-white/50 hover:text-white/70 hover:underline transition-colors"
                      >
                        {truncateAddress(evt.reviewer)}
                      </a>
                    </td>
                    <td className={`px-4 py-2 text-center font-mono tabular-nums font-medium text-sm ${scolor}`}>
                      {scoreN > 0 ? '+' : ''}{scoreN}
                    </td>
                    <td className="px-4 py-2">
                      <span className="text-xs text-white/40">{evt.tag}</span>
                    </td>
                    <td className="px-4 py-2 text-right">
                      {evt.txHash && evt.txHash !== '0x' ? (
                        <a
                          href={EXPLORER_TX_URL(evt.txHash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-xs text-white/40 hover:text-white/70 hover:underline transition-colors"
                        >
                          {truncateHash(evt.txHash, 6)}
                        </a>
                      ) : (
                        <span className="text-white/20 text-xs">-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-start gap-1 sm:gap-4">
      <span className="text-xs text-white/30 sm:w-36 flex-shrink-0 pt-0.5">{label}</span>
      <div className="flex-1">{children}</div>
    </div>
  );
}
