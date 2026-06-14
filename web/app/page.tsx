'use client';

import { useState } from 'react';
import Link from 'next/link';

const PLACEHOLDER = `// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

contract Vault {
    mapping(address => uint256) public balances;

    function deposit() external payable {
        balances[msg.sender] += msg.value;
    }

    function withdraw(uint256 amount) external {
        require(balances[msg.sender] >= amount, "Insufficient balance");
        (bool ok, ) = msg.sender.call{value: amount}("");
        require(ok, "Transfer failed");
        balances[msg.sender] -= amount; // reentrancy: state updated after external call
    }
}`;

export default function AuditPage() {
  const [source, setSource] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!source.trim()) return;
    setSubmitting(true);
    setApiError(null);
    try {
      const resp = await fetch('/api/audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source }),
      });
      if (!resp.ok) {
        const body = await resp.json().catch(() => ({})) as Record<string, unknown>;
        throw new Error((body.error as string | undefined) ?? `HTTP ${resp.status}`);
      }
      const data = await resp.json() as { auditId?: string; jobId?: string };
      if (data.auditId) {
        setSubmittedId(data.auditId);
      } else if (data.jobId) {
        setSubmittedId(data.jobId);
      }
    } catch (err) {
      setApiError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-8 py-8">
      {/* Hero */}
      <div className="pb-2">
        <p className="text-red-500 text-xs font-mono uppercase tracking-widest mb-4">Mantle Security</p>
        <h1 className="text-6xl font-semibold text-white leading-[1.1] mb-6">MantleShield</h1>
        <p className="text-lg text-white/40 max-w-xl leading-relaxed mb-10">
          Proves exploits on a live Mantle fork. Gas deltas measured, not estimated. ERC-8004 reputation at stake.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-5 gap-6">
        {/* Audit form */}
        <div className="lg:col-span-3">
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-5">
              <label className="block text-sm font-medium text-white/70 mb-3">
                Paste your Solidity contract
              </label>
              <textarea
                value={source}
                onChange={(e) => setSource(e.target.value)}
                placeholder={PLACEHOLDER}
                rows={16}
                className="w-full text-xs border border-white/[0.08] rounded-lg p-3 resize-none focus:outline-none focus:ring-1 focus:ring-red-500/50 bg-black/40 leading-relaxed text-white/70 placeholder-white/20"
                style={{ fontFamily: 'var(--font-geist-mono), monospace' }}
              />
              <div className="mt-3 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setSource(PLACEHOLDER)}
                  className="text-xs text-white/30 hover:text-white/60 underline transition-colors"
                >
                  Load example contract
                </button>
                <button
                  type="submit"
                  disabled={submitting || !source.trim()}
                  className="px-5 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-medium rounded-md transition-colors disabled:opacity-50"
                >
                  {submitting ? (
                    <span className="flex items-center gap-2">
                      <span className="inline-block w-3 h-3 border-2 border-white border-t-transparent rounded-full animate-spin" />
                      Auditing...
                    </span>
                  ) : (
                    'Run Audit'
                  )}
                </button>
              </div>
            </div>

            {apiError && (
              <div className="bg-red-500/5 border border-red-500/20 rounded-xl p-4">
                <p className="text-sm font-medium text-red-400">Audit failed</p>
                <p className="text-xs text-red-400/70 mt-1">{apiError}</p>
              </div>
            )}

            {submittedId && (
              <div className="bg-emerald-500/5 border border-emerald-500/20 rounded-xl p-4">
                <p className="text-sm font-medium text-emerald-400">Audit submitted</p>
                <p className="text-xs text-emerald-400/70 mt-1">
                  Audit ID:{' '}
                  <Link
                    href={`/audit/${submittedId}`}
                    className="font-mono underline hover:text-emerald-300 transition-colors"
                  >
                    {submittedId}
                  </Link>
                </p>
              </div>
            )}
          </form>
        </div>

        {/* How it works + sidebar */}
        <div className="lg:col-span-2 space-y-4">
          <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-5 hover:bg-white/[0.04] hover:border-white/[0.1] hover:-translate-y-[2px] transition">
            <h2 className="text-sm font-medium text-white mb-4">How it works</h2>
            <ol className="space-y-3">
              {[
                {
                  n: '01',
                  title: 'Static analysis',
                  detail: 'Slither + 20 Mantle-specific rules (15 gas + 5 EigenDA DA rules)',
                },
                {
                  n: '02',
                  title: 'LLM synthesis',
                  detail: 'OpenRouter multi-model. Never produces clean pass on tool failure.',
                },
                {
                  n: '03',
                  title: 'PoC generation',
                  detail: 'Foundry test per CRITICAL/HIGH finding. Merkle root anchored on-chain.',
                },
                {
                  n: '04',
                  title: 'Gas profiling',
                  detail: 'Benchmark pairs deployed to Mantle Sepolia. Savings measured, not estimated.',
                },
                {
                  n: '05',
                  title: 'On-chain attestation',
                  detail: 'IPFS report pinned. Verdict + EIP-712 signature recorded on Mantle.',
                },
                {
                  n: '06',
                  title: 'Reputation stake',
                  detail: 'Agent wagers ERC-8004 rep on each finding. Auto-slashed on false-positive.',
                },
              ].map(({ n, title, detail }) => (
                <li key={n} className="flex gap-3 text-sm">
                  <span className="flex-shrink-0 text-red-500 font-mono text-xs tabular-nums pt-0.5">{n}</span>
                  <div>
                    <span className="font-medium text-white/80">{title}:</span>{' '}
                    <span className="text-white/40 text-xs">{detail}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-5 hover:bg-white/[0.04] hover:border-white/[0.1] hover:-translate-y-[2px] transition">
            <h2 className="text-sm font-medium text-white mb-3">Quick links</h2>
            <div className="space-y-0 text-sm">
              <Link
                href="/explorer"
                className="flex items-center justify-between text-white/40 hover:text-white py-2 border-b border-white/[0.04] transition-colors"
              >
                <span>Browse public audits</span>
                <span className="text-white/20">→</span>
              </Link>
              <Link
                href="/agent"
                className="flex items-center justify-between text-white/40 hover:text-white py-2 border-b border-white/[0.04] transition-colors"
              >
                <span>Agent ERC-8004 identity</span>
                <span className="text-white/20">→</span>
              </Link>
              <a
                href="https://sepolia.mantlescan.xyz"
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between text-white/40 hover:text-white py-2 transition-colors"
              >
                <span>Mantle Sepolia explorer</span>
                <span className="text-white/20">↗</span>
              </a>
            </div>
          </div>

          <div className="bg-white/[0.02] border border-white/[0.06] rounded-xl p-4 text-xs text-white/40">
            <p className="font-medium text-white/60 mb-1">EigenDA gas model</p>
            <p className="leading-relaxed">
              On Mantle, L1 data posting dominates (~90% of tx cost). Calldata bytes posted to EigenDA
              cost significantly more than L2 execution. MantleShield applies 20 rules calibrated to
              this model. Competitors calibrate for Ethereum mainnet.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
