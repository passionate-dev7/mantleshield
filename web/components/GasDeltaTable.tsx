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
      <div className="border border-gray-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 bg-gray-50 border-b border-gray-200">
          <h3 className="text-sm font-semibold text-gray-700">Gas Benchmarks (Measured on Mantle Sepolia)</h3>
        </div>
        <div className="p-4">
          <div className="animate-pulse space-y-2">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-10 bg-gray-100 rounded" />
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (!records.length) {
    return (
      <div className="border border-gray-200 rounded-lg overflow-hidden">
        <div className="px-4 py-3 bg-gray-50 border-b border-gray-200">
          <h3 className="text-sm font-semibold text-gray-700">Gas Benchmarks (Measured on Mantle Sepolia)</h3>
        </div>
        <div className="p-6 text-center text-sm text-gray-500">
          No gas benchmarks recorded for this audit.
        </div>
      </div>
    );
  }

  return (
    <div className="border border-gray-200 rounded-lg overflow-hidden">
      <div className="px-4 py-3 bg-gray-50 border-b border-gray-200 flex items-center justify-between">
        <h3 className="text-sm font-semibold text-gray-700">
          Gas Benchmarks
          <span className="ml-1.5 text-xs font-normal text-gray-500">measured on Mantle Sepolia — not estimated</span>
        </h3>
        {totalSavedMNT != null && totalSavedMNT > 0n && (
          <span className="text-xs font-medium text-green-700 bg-green-50 px-2 py-0.5 rounded border border-green-200">
            Total: {formatMNT(totalSavedMNT)} saved
          </span>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-100 bg-gray-50">
              <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">Rule</th>
              <th className="text-left px-4 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">Suggestion</th>
              <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">Original gas</th>
              <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">Optimized</th>
              <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">Saved %</th>
              <th className="text-right px-4 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">MNT / 1k calls</th>
              <th className="text-center px-4 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">DA layers</th>
              <th className="text-center px-4 py-2 text-xs font-semibold text-gray-500 uppercase tracking-wide">Proof</th>
            </tr>
          </thead>
          <tbody>
            {records.map(({ record, recordId }) => {
              const pct = gasSavingPercent(record.originalGas, record.optimizedGas);
              const savedGas = record.originalGas - record.optimizedGas;
              const hasBefore = record.originalTxHash !== '0x0000000000000000000000000000000000000000000000000000000000000000';
              const hasAfter = record.optimizedTxHash !== '0x0000000000000000000000000000000000000000000000000000000000000000';

              return (
                <tr key={recordId.toString()} className="border-b border-gray-50 hover:bg-gray-50 transition-colors">
                  <td className="px-4 py-3">
                    <span className="font-mono text-xs bg-gray-100 text-gray-700 px-1.5 py-0.5 rounded">
                      {record.ruleId || `#${recordId}`}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <p className="text-xs text-gray-700 max-w-xs">{record.suggestion}</p>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="font-mono text-xs text-gray-600">
                      {record.originalGas.toLocaleString()}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="font-mono text-xs text-green-700">
                      {record.optimizedGas.toLocaleString()}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className={`font-semibold text-xs ${savedGas > 0n ? 'text-green-700' : 'text-gray-500'}`}>
                      {pct}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="font-mono text-xs text-gray-800">
                      {formatMNT(record.mntPer1000Calls)}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className="text-xs text-gray-600">{daLayerLabel(record.daLayers)}</span>
                  </td>
                  <td className="px-4 py-3 text-center">
                    <div className="flex items-center justify-center gap-2">
                      {hasBefore && (
                        <a
                          href={EXPLORER_TX_URL(record.originalTxHash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-mantle-600 hover:text-mantle-800 font-mono underline"
                        >
                          before
                        </a>
                      )}
                      {hasAfter && (
                        <a
                          href={EXPLORER_TX_URL(record.optimizedTxHash)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-mantle-600 hover:text-mantle-800 font-mono underline"
                        >
                          after
                        </a>
                      )}
                      {!hasBefore && !hasAfter && (
                        <span className="text-xs text-gray-400">—</span>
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
