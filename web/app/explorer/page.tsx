'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchRecentAttestedEvents, fetchAuditCount } from '../../lib/chain-reads';
import type { AttestedEvent } from '../../lib/types';
import { truncateHash, truncateAddress, riskScoreLabel, formatTimestamp } from '../../lib/utils';
import { EXPLORER_TX_URL } from '../../lib/contracts';
import { SeverityBadge } from '../../components/SeverityBadge';
import { SEVERITY_LABELS } from '../../lib/types';

export default function ExplorerPage() {
  const [events, setEvents] = useState<AttestedEvent[]>([]);
  const [auditCount, setAuditCount] = useState<bigint | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setLoading(true);
      setError(null);
      try {
        const [evts, count] = await Promise.all([
          fetchRecentAttestedEvents(50),
          fetchAuditCount(),
        ]);
        if (!cancelled) {
          setEvents(evts);
          setAuditCount(count);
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

  return (
    <div className="space-y-6 py-8">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <p className="text-red-500 text-xs font-mono uppercase tracking-widest mb-3">On-chain Registry</p>
          <h1 className="text-4xl font-semibold text-white">Audit Explorer</h1>
          <p className="text-sm text-white/40 mt-1">
            All on-chain attestations from MantleShield / Mantle Sepolia 5003
          </p>
        </div>
        {auditCount != null && (
          <div className="text-right">
            <p className="text-3xl font-mono tabular-nums text-white">{auditCount.toString()}</p>
            <p className="text-xs text-white/30 mt-0.5">total audits</p>
          </div>
        )}
      </div>

      {/* Content */}
      {loading && (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-16 bg-white/[0.02] rounded-xl" />
          ))}
        </div>
      )}

      {error && (
        <div className="border border-red-500/20 rounded-xl p-6 bg-red-500/5">
          <p className="text-sm text-red-400 font-medium">Failed to load attestations</p>
          <p className="text-xs text-red-400/60 mt-1">{error}</p>
          <p className="text-xs text-red-400/40 mt-2">
            Ensure NEXT_PUBLIC_AUDIT_ATTESTATION_ADDR and NEXT_PUBLIC_DEPLOY_BLOCK_NUMBER are set in .env.local
          </p>
        </div>
      )}

      {!loading && !error && events.length === 0 && (
        <div className="text-center py-20 text-white/20 border border-white/[0.06] rounded-xl bg-white/[0.01]">
          <p className="text-lg font-medium mb-2">No audits found</p>
          <p className="text-sm">
            Deploy contracts and run the first audit to see results here.
          </p>
          <Link
            href="/"
            className="mt-4 inline-block text-sm text-red-400 hover:text-red-300 transition-colors"
          >
            Run an audit
          </Link>
        </div>
      )}

      {!loading && events.length > 0 && (
        <div className="bg-white/[0.01] border border-white/[0.06] rounded-xl overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/[0.06] bg-white/[0.02]">
                <th
                  className="text-left px-4 py-3 text-xs text-white/30 uppercase tracking-wide"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  Audit ID
                </th>
                <th
                  className="text-left px-4 py-3 text-xs text-white/30 uppercase tracking-wide"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  Target
                </th>
                <th
                  className="text-left px-4 py-3 text-xs text-white/30 uppercase tracking-wide"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  Auditor
                </th>
                <th
                  className="text-center px-4 py-3 text-xs text-white/30 uppercase tracking-wide"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  Risk
                </th>
                <th
                  className="text-center px-4 py-3 text-xs text-white/30 uppercase tracking-wide"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  PoC root
                </th>
                <th
                  className="text-right px-4 py-3 text-xs text-white/30 uppercase tracking-wide"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  Tx
                </th>
              </tr>
            </thead>
            <tbody>
              {events.map((evt) => {
                const { label, color } = riskScoreLabel(evt.riskScore);
                const hasPoc =
                  evt.pocRoot !== '0x0000000000000000000000000000000000000000000000000000000000000000';
                return (
                  <tr
                    key={evt.auditId.toString()}
                    className="border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors"
                  >
                    <td className="px-4 py-3">
                      <Link
                        href={`/audit/${evt.auditId.toString()}`}
                        className="font-mono text-red-400 hover:text-red-300 font-medium transition-colors"
                      >
                        #{evt.auditId.toString()}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-white/40">
                        {truncateHash(evt.targetHash)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-white/40">
                        {truncateAddress(evt.auditor)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <div className="flex flex-col items-center gap-0.5">
                        <span className={`text-sm font-mono tabular-nums font-medium ${color}`}>{evt.riskScore}</span>
                        <span className={`text-xs ${color} opacity-70`}>{label.replace(' Risk', '')}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center">
                      {hasPoc ? (
                        <span
                          title={evt.pocRoot}
                          className="text-xs text-white/50 bg-white/[0.03] px-2 py-0.5 rounded border border-white/[0.08] font-mono cursor-help"
                        >
                          {truncateHash(evt.pocRoot, 6)}
                        </span>
                      ) : (
                        <span className="text-xs text-white/20">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {evt.txHash && evt.txHash !== '0x' ? (
                        <a
                          href={EXPLORER_TX_URL(evt.txHash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-xs text-white/40 hover:text-white/70 underline transition-colors"
                        >
                          {truncateHash(evt.txHash, 6)}
                        </a>
                      ) : (
                        <span className="text-xs text-white/20">-</span>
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
