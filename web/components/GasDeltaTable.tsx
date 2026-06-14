'use client';

import type { GasRecord } from '../lib/types';
import { formatMNT, gasSavingPercent, truncateHash, daLayerLabel } from '../lib/utils';
import { EXPLORER_TX_URL } from '../lib/contracts';

interface GasDeltaTableProps {
  records: { record: GasRecord; recordId: bigint }[];
  totalSavedMNT?: bigint;
  loading?: boolean;
}

export function GasDeltaTable({ records, totalSavedMNT, loading }: GasDeltaTableProps) {
  if (loading) {
    return (
      <div className="bg-white/[0.01] border border-white/[0.06] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-white/[0.06]">
          <h3 className="text-sm font-medium text-white/70">Gas Benchmarks (Measured on Mantle Sepolia)</h3>
        </div>
        <div className="p-4">
          <div className="animate-pulse space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-white/[0.02] rounded-lg" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!records.length) {
    return (
      <div className="bg-white/[0.01] border border-white/[0.06] rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-white/[0.06]">
          <h3 className="text-sm font-medium text-white/70">Gas Benchmarks (Measured on Mantle Sepolia)</h3>
        </div>
        <div className="p-6 text-center text-sm text-white/20">
          No gas benchmarks recorded for this audit.
        </div>
      </div>
    );
  }

  return (
    <div className="bg-white/[0.01] border border-white/[0.06] rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between">
        <h3 className="text-sm font-medium text-white/70">
          Gas Benchmarks
          <span className="ml-1.5 text-xs font-normal text-white/30">measured on Mantle Sepolia, not estimated</span>
        </h3>
        {totalSavedMNT != null && totalSavedMNT > 0n && (
          <span className="text-xs font-mono text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
            Total: {formatMNT(totalSavedMNT)} saved
          </span>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/[0.06] bg-white/[0.01]">
              <th
                className="text-left px-4 py-2 text-xs text-white/30 uppercase tracking-wide"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              >
                Rule
              </th>
              <th
                className="text-left px-4 py-2 text-xs text-white/30 uppercase tracking-wide"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              >
                Suggestion
              </th>
              <th
                className="text-right px-4 py-2 text-xs text-white/30 uppercase tracking-wide"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              >
                Original gas
              </th>
              <th
                className="text-right px-4 py-2 text-xs text-white/30 uppercase tracking-wide"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              >
                Optimized
              </th>
              <th
                className="text-right px-4 py-2 text-xs text-white/30 uppercase tracking-wide"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              >
                Saved %
              </th>
              <th
                className="text-right px-4 py-2 text-xs text-white/30 uppercase tracking-wide"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              >
                MNT / 1k calls
              </th>
              <th
                className="text-center px-4 py-2 text-xs text-white/30 uppercase tracking-wide"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              >
                DA layers
              </th>
              <th
                className="text-center px-4 py-2 text-xs text-white/30 uppercase tracking-wide"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              >
                Proof
              </th>
            </tr>
          </thead>
          <tbody>
            {records.map(({ record, recordId }) => {
              const pct = gasSavingPercent(record.originalGas, record.optimizedGas);
              const savedGas = record.originalGas - record.optimizedGas;
              const hasBefore = record.originalTxHash !== '0x0000000000000000000000000000000000000000000000000000000000000000';
              const hasAfter = record.optimizedTxHash !== '0x0000000000000000000000000000000000000000000000000000000000000000';

              return (
                <tr key={recordId.toString()} className="border-b border-white/[0.04] hover:bg-white/[0.02] transition-colors">
                  <td className="px-4 py-3">
                    <span
                      className="text-xs bg-white/[0.03] text-white/50 border border-white/[0.08] px-1.5 py-0.5 rounded"
                      style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                    >
                      {record.ruleId || `#${recordId}`}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-xs text-white/50 max-w-xs">{record.suggestion}</p>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="font-mono tabular-nums text-xs text-white/40">
                      {record.originalGas.toLocaleString()}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="font-mono tabular-nums text-xs text-emerald-400">
                      {record.optimizedGas.toLocaleString()}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className={`font-mono tabular-nums text-xs font-medium ${savedGas > 0n ? 'text-emerald-400' : 'text-white/30'}`}>
                      {pct}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="font-mono tabular-nums text-xs text-white/60">
                      {formatMNT(record.mntPer1000Calls)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className="text-xs text-white/40">{daLayerLabel(record.daLayers)}</span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <div className="flex items-center justify-center gap-2">
                      {hasBefore && (
                        <a
                          href={EXPLORER_TX_URL(record.originalTxHash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-white/40 hover:text-white/70 font-mono underline transition-colors"
                        >
                          before
                        </a>
                      )}
                      {hasAfter && (
                        <a
                          href={EXPLORER_TX_URL(record.optimizedTxHash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-white/40 hover:text-white/70 font-mono underline transition-colors"
                        >
                          after
                        </a>
                      )}
                      {!hasBefore && !hasAfter && (
                        <span className="text-xs text-white/20">-</span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
