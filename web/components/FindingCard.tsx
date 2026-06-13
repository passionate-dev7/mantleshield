'use client';

import { useState } from 'react';
import { SeverityBadge } from './SeverityBadge';
import { SEVERITY_LABELS } from '../lib/types';
import type { SignedFinding, IpfsFinding } from '../lib/types';
import { truncateHash, cn } from '../lib/utils';
import { EXPLORER_TX_URL } from '../lib/contracts';

interface FindingCardProps {
  // On-chain signed finding from getFindings()
  onChainFinding?: SignedFinding;
  // Off-chain enriched finding from IPFS report
  ipfsFinding?: IpfsFinding;
  auditId?: bigint;
  pocRoot?: `0x${string}`;
}

export function FindingCard({ onChainFinding, ipfsFinding, auditId, pocRoot }: FindingCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [showTrace, setShowTrace] = useState(false);

  const severity = ipfsFinding?.severity
    ? ipfsFinding.severity
    : onChainFinding
    ? SEVERITY_LABELS[onChainFinding.severity] ?? 'INFO'
    : 'INFO';

  const title = ipfsFinding?.title ?? truncateHash(onChainFinding?.findingId ?? '0x');
  const rationale = ipfsFinding?.rationale ?? onChainFinding?.rationale ?? '';
  const suggestion = ipfsFinding?.suggestion ?? '';
  const mantleSpecific = ipfsFinding?.mantleSpecific ?? false;
  const line = ipfsFinding?.line;
  const snippet = ipfsFinding?.snippet;
  // pocContent is the base64-encoded .t.sol file content (set by the pipeline).
  // pocFile is just the filename — do NOT pass it to atob().
  const pocContent = ipfsFinding?.pocContent;
  const pocFile = ipfsFinding?.pocFile;
  const pocCommand = ipfsFinding?.pocForgeCommand;
  const trace = ipfsFinding?.reasoning_trace;

  function downloadPoC() {
    if (!pocContent) return;
    let decoded: string;
    try {
      decoded = atob(pocContent);
    } catch {
      console.error('[FindingCard] pocContent is not valid base64');
      return;
    }
    const blob = new Blob([decoded], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = pocFile ?? `test_PoC_${ipfsFinding?.id ?? 'finding'}.t.sol`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="border border-gray-200 rounded-lg bg-white overflow-hidden">
      {/* Header */}
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-gray-50 transition-colors"
      >
        <SeverityBadge severity={severity} className="mt-0.5 flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-gray-900 text-sm">{title}</span>
            {mantleSpecific && (
              <span className="text-xs px-1.5 py-0.5 bg-purple-50 text-purple-700 border border-purple-200 rounded font-medium">
                Mantle-specific
              </span>
            )}
            {line != null && (
              <span className="text-xs text-gray-500">line {line}</span>
            )}
          </div>
          {!expanded && (
            <p className="text-xs text-gray-500 mt-0.5 truncate">{rationale}</p>
          )}
        </div>
        <span className="text-gray-400 text-sm flex-shrink-0 mt-0.5">
          {expanded ? '▲' : '▼'}
        </span>
      </button>

      {/* Expanded body */}
      {expanded && (
        <div className="px-4 pb-4 border-t border-gray-100 space-y-4 pt-3">
          {/* Code snippet */}
          {snippet && (
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
                Affected code
              </p>
              <pre className="bg-gray-900 text-gray-100 text-xs p-3 rounded overflow-x-auto leading-relaxed">
                <code>{snippet}</code>
              </pre>
            </div>
          )}

          {/* Rationale */}
          <div>
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
              Finding
            </p>
            <p className="text-sm text-gray-700 leading-relaxed">{rationale}</p>
          </div>

          {/* Suggestion */}
          {suggestion && (
            <div>
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-1.5">
                Suggested fix
              </p>
              <p className="text-sm text-gray-700 leading-relaxed">{suggestion}</p>
            </div>
          )}

          {/* PoC section */}
          {(pocContent || pocCommand) && (
            <div className="border border-purple-200 rounded-lg p-3 bg-purple-50">
              <div className="flex items-center justify-between mb-2">
                <p className="text-xs font-semibold text-purple-800 uppercase tracking-wide">
                  Proof-of-Concept exploit
                </p>
                {pocContent && (
                  <button
                    type="button"
                    onClick={downloadPoC}
                    className="text-xs text-purple-700 border border-purple-300 rounded px-2 py-0.5 hover:bg-purple-100 transition-colors font-medium"
                  >
                    Download .t.sol
                  </button>
                )}
              </div>
              {pocCommand && (
                <div>
                  <p className="text-xs text-purple-700 mb-1">Run locally:</p>
                  <pre className="bg-purple-900 text-purple-100 text-xs p-2 rounded overflow-x-auto">
                    <code>{pocCommand}</code>
                  </pre>
                </div>
              )}
              {pocRoot && pocRoot !== '0x0000000000000000000000000000000000000000000000000000000000000000' && (
                <p className="text-xs text-purple-600 mt-2">
                  PoC Merkle root anchored on-chain:{' '}
                  <span className="font-mono">{truncateHash(pocRoot)}</span>
                </p>
              )}
            </div>
          )}

          {/* On-chain signature */}
          {onChainFinding && (
            <div className="border border-gray-100 rounded p-3 bg-gray-50">
              <p className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">
                EIP-712 on-chain signature
              </p>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-gray-500">Finding ID</span>
                  <p className="font-mono text-gray-800 mt-0.5">{truncateHash(onChainFinding.findingId)}</p>
                </div>
                <div>
                  <span className="text-gray-500">Severity (uint8)</span>
                  <p className="font-mono text-gray-800 mt-0.5">{onChainFinding.severity}</p>
                </div>
                <div className="col-span-2">
                  <span className="text-gray-500">Agent signature</span>
                  <p className="font-mono text-gray-800 mt-0.5 break-all">{truncateHash(onChainFinding.signature, 16)}</p>
                </div>
              </div>
            </div>
          )}

          {/* Reasoning trace (collapsible) */}
          {trace && (
            <div>
              <button
                type="button"
                onClick={() => setShowTrace((s) => !s)}
                className="text-xs text-gray-500 hover:text-gray-800 underline"
              >
                {showTrace ? 'Hide' : 'Show'} AI reasoning trace
              </button>
              {showTrace && (
                <pre className="mt-2 text-xs bg-gray-50 border border-gray-200 p-3 rounded overflow-x-auto whitespace-pre-wrap text-gray-700">
                  {trace}
                </pre>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
