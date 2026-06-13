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
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Audit Explorer</h1>
          <p className="text-sm text-gray-500 mt-0.5">
            All on-chain attestations from MantleShield — Mantle Sepolia 5003
          </p>
        </div>
        {auditCount != null && (
          <div className="text-right">
            <p className="text-2xl font-bold text-mantle-700">{auditCount.toString()}</p>
            <p className="text-xs text-gray-500">total audits</p>
          </div>
        )}
      </div>

      {/* Content */}
      {loading && (
        <div className="space-y-3 animate-pulse">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-16 bg-gray-100 rounded-lg" />
          ))}
        </div>
      )}

      {error && (
        <div className="border border-red-200 rounded-lg p-6 bg-red-50">
          <p className="text-sm text-red-700 font-semibold">Failed to load attestations</p>
          <p className="text-xs text-red-600 mt-1">{error}</p>
          <p className="text-xs text-red-500 mt-2">
            Ensure NEXT_PUBLIC_AUDIT_ATTESTATION_ADDR and NEXT_PUBLIC_DEPLOY_BLOCK_NUMBER are set in .env.local
          </p>
        </div>
      )}

      {!loading && !error && events.length === 0 && (
        <div className="text-center py-20 text-gray-500 border border-gray-200 rounded-lg bg-white">
          <p className="text-lg font-medium mb-2">No audits found</p>
          <p className="text-sm">
            Deploy contracts and run the first audit to see results here.
          </p>
          <Link
            href="/"
            className="mt-4 inline-block text-sm text-mantle-600 hover:underline"
          >
            Run an audit
          </Link>
        </div>
      )}

      {!loading && events.length > 0 && (
        <div className="bg-white border border-gray-200 rounded-lg overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 bg-gray-50">
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  Audit ID
                </th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  Target
                </th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  Auditor
                </th>
                <th className="text-center px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  Risk
                </th>
                <th className="text-center px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">
                  PoC root
                </th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wide">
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
                    className="border-b border-gray-50 hover:bg-gray-50 transition-colors"
                  >
                    <td className="px-4 py-3">
                      <Link
                        href={`/audit/${evt.auditId.toString()}`}
                        className="font-mono text-mantle-600 hover:text-mantle-800 font-semibold"
                      >
                        #{evt.auditId.toString()}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-gray-600">
                        {truncateHash(evt.targetHash)}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="font-mono text-xs text-gray-600">
                        {truncateAddress(evt.auditor)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <div className="flex flex-col items-center gap-0.5">
                        <span className={`text-sm font-bold ${color}`}>{evt.riskScore}</span>
                        <span className={`text-xs ${color}`}>{label.replace(' Risk', '')}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-center">
                      {hasPoc ? (
                        <span
                          title={evt.pocRoot}
                          className="text-xs text-purple-700 bg-purple-50 px-2 py-0.5 rounded border border-purple-200 font-medium cursor-help"
                        >
                          {truncateHash(evt.pocRoot, 6)}
                        </span>
                      ) : (
                        <span className="text-xs text-gray-400">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      {evt.txHash && evt.txHash !== '0x' ? (
                        <a
                          href={EXPLORER_TX_URL(evt.txHash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="font-mono text-xs text-mantle-600 hover:text-mantle-800 underline"
                        >
                          {truncateHash(evt.txHash, 6)}
                        </a>
                      ) : (
                        <span className="text-xs text-gray-400">—</span>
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
