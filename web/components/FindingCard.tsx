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
  // pocFile is just the filename -- do NOT pass it to atob().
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
    <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl overflow-hidden">
      {/* Header */}
      <button
        type="button"
        onClick={() => setExpanded((e) => !e)}
        className="w-full flex items-start gap-3 px-4 py-3 text-left hover:bg-white/[0.02] transition-colors"
      >
        <SeverityBadge severity={severity} className="mt-0.5 flex-shrink-0" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-white text-sm">{title}</span>
            {mantleSpecific && (
              <span className="text-xs px-1.5 py-0.5 bg-white/[0.04] text-white/50 border border-white/[0.08] rounded font-mono">
                Mantle-specific
              </span>
            )}
            {line != null && (
              <span className="text-xs text-white/30 font-mono">line {line}</span>
            )}
          </div>
          {!expanded && (
            <p className="text-xs text-white/40 mt-0.5 truncate">{rationale}</p>
          )}
        </div>
        <span className="text-white/30 text-xs flex-shrink-0 mt-0.5">
          {expanded ? '▲' : '▼'}
        </span>
      </button>

      {/* Expanded body */}
      {expanded && (
        <div className="px-4 pb-4 border-t border-white/[0.04] space-y-4 pt-3">
          {/* Code snippet */}
          {snippet && (
            <div>
              <p
                className="text-xs text-white/30 uppercase tracking-wide mb-1.5"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              >
                Affected code
              </p>
              <pre
                className="bg-black/60 text-emerald-400/80 text-xs p-3 rounded-lg overflow-x-auto leading-relaxed border border-white/[0.06]"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              >
                <code>{snippet}</code>
              </pre>
            </div>
          )}

          {/* Rationale */}
          <div>
            <p
              className="text-xs text-white/30 uppercase tracking-wide mb-1.5"
              style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
            >
              Finding
            </p>
            <p className="text-sm text-white/60 leading-relaxed">{rationale}</p>
          </div>

          {/* Suggestion */}
          {suggestion && (
            <div>
              <p
                className="text-xs text-white/30 uppercase tracking-wide mb-1.5"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              >
                Suggested fix
              </p>
              <p className="text-sm text-white/60 leading-relaxed">{suggestion}</p>
            </div>
          )}

          {/* PoC section */}
          {(pocContent || pocCommand) && (
            <div className="bg-red-500/5 border border-red-500/15 rounded-xl p-3">
              <div className="flex items-center justify-between mb-2">
                <p
                  className="text-xs text-red-400/70 uppercase tracking-wide"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  Proof-of-Concept exploit
                </p>
                {pocContent && (
                  <button
                    type="button"
                    onClick={downloadPoC}
                    className="text-xs text-white/40 hover:text-white/70 border border-white/[0.08] hover:border-white/[0.2] rounded px-2 py-0.5 transition-colors"
                  >
                    Download .t.sol
                  </button>
                )}
              </div>
              {pocCommand && (
                <div>
                  <p className="text-xs text-white/30 mb-1">Run locally:</p>
                  <pre
                    className="bg-black text-red-400/80 text-xs p-2 rounded-lg overflow-x-auto border border-red-500/10"
                    style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                  >
                    <code>{pocCommand}</code>
                  </pre>
                </div>
              )}
              {pocRoot && pocRoot !== '0x0000000000000000000000000000000000000000000000000000000000000000' && (
                <p
                  className="text-xs text-white/30 mt-2"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
                  PoC Merkle root anchored on-chain:{' '}
                  <span className="text-white/50">{truncateHash(pocRoot)}</span>
                </p>
              )}
            </div>
          )}

          {/* On-chain signature */}
          {onChainFinding && (
            <div className="border border-white/[0.06] rounded-xl p-3 bg-white/[0.01]">
              <p
                className="text-xs text-white/30 uppercase tracking-wide mb-2"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              >
                EIP-712 on-chain signature
              </p>
              <div className="grid grid-cols-2 gap-2 text-xs" style={{ fontFamily: 'var(--font-geist-mono), monospace' }}>
                <div>
                  <span className="text-white/30">Finding ID</span>
                  <p className="text-white/60 mt-0.5">{truncateHash(onChainFinding.findingId)}</p>
                </div>
                <div>
                  <span className="text-white/30">Severity (uint8)</span>
                  <p className="text-white/60 mt-0.5">{onChainFinding.severity}</p>
                </div>
                <div className="col-span-2">
                  <span className="text-white/30">Agent signature</span>
                  <p className="text-white/60 mt-0.5 break-all">{truncateHash(onChainFinding.signature, 16)}</p>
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
                className="text-xs text-white/30 hover:text-white/60 underline transition-colors"
              >
                {showTrace ? 'Hide' : 'Show'} AI reasoning trace
              </button>
              {showTrace && (
                <pre
                  className="mt-2 text-xs bg-black/40 border border-white/[0.06] p-3 rounded-lg overflow-x-auto whitespace-pre-wrap text-white/40"
                  style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
                >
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
